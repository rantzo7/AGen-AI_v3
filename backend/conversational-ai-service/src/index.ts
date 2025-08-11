import express from 'express';
import dotenv from 'dotenv';
import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';
import Redis from 'ioredis';
import amqp from 'amqplib';

dotenv.config();

const app = express();
const port = process.env.PORT || 3004;

const geminiApiKey = process.env.GEMINI_API_KEY;
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
const rabbitmqUrl = process.env.RABBITMQ_URL || 'amqp://localhost';
const campaignServiceUrl = process.env.CAMPAIGN_SERVICE_URL || 'http://localhost:3002'; // URL for the Campaign Service

if (!geminiApiKey) {
  console.error('GEMINI_API_KEY is not defined in environment variables.');
  process.exit(1);
}

const genAI = new GoogleGenerativeAI(geminiApiKey);
const model = genAI.getGenerativeModel({ model: "gemini-pro" });

const redis = new Redis(redisUrl);

let channel: amqp.Channel;
let connection: amqp.Connection;

async function connectRabbitMQ() {
  try {
    connection = await amqp.connect(rabbitmqUrl);
    channel = await connection.createChannel();
    await channel.assertQueue('ad_generation_requests', { durable: true });
    console.log('Connected to RabbitMQ');
  } catch (error) {
    console.error('Failed to connect to RabbitMQ:', error);
    // Implement a retry mechanism or graceful degradation
  }
}

connectRabbitMQ();

app.use(express.json());

app.get('/', (req, res) => {
  res.send('Conversational AI Service is running!');
});

// Define the tools for Gemini
const tools = [
  {
    function_declarations: [
      {
        name: "get_campaign_performance",
        description: "Get performance data for a specific advertising campaign, ad set, or ad.",
        parameters: {
          type: "object",
          properties: {
            campaignId: {
              type: "string",
              description: "The ID of the campaign, ad set, or ad to get performance data for.",
            },
            userId: {
              type: "string",
              description: "The ID of the user who owns the campaign.",
            },
            level: {
              type: "string",
              description: "The level of performance data to retrieve (campaign, adset, or ad). Defaults to 'campaign'.",
              enum: ["campaign", "adset", "ad"],
              default: "campaign",
            },
          },
          required: ["campaignId", "userId"],
        },
      },
      {
        name: "create_ad_set",
        description: "Create a new ad set within an existing campaign.",
        parameters: {
          type: "object",
          properties: {
            campaignId: {
              type: "string",
              description: "The ID of the campaign to which the new ad set will belong.",
            },
            adSetName: {
              type: "string",
              description: "The name of the new ad set.",
            },
            budget: {
              type: "number",
              description: "The daily budget for the ad set in USD.",
            },
            targetingDetails: {
              type: "object",
              description: "A JSON object specifying the audience targeting for the ad set (e.g., geo_locations, age_min, age_max, genders, interests).",
              // Example structure for targetingDetails, can be more detailed if needed
              properties: {
                geo_locations: {
                  type: "object",
                  properties: {
                    countries: {
                      type: "array",
                      items: { type: "string" }
                    }
                  }
                },
                age_min: { type: "number" },
                age_max: { type: "number" },
                genders: {
                  type: "array",
                  items: { type: "number" } // 1 for male, 2 for female, 0 for all
                },
                interests: {
                  type: "array",
                  items: { type: "string" }
                }
              },
              required: ["geo_locations"] // Example, adjust as per actual Meta API requirements
            },
            userId: {
              type: "string",
              description: "The ID of the user creating the ad set.",
            },
          },
          required: ["campaignId", "adSetName", "budget", "targetingDetails", "userId"],
        },
      },
      {
        name: "update_ad_set_budget",
        description: "Update the daily budget of an existing ad set.",
        parameters: {
          type: "object",
          properties: {
            adSetId: {
              type: "string",
              description: "The ID of the ad set to update.",
            },
            newBudget: {
              type: "number",
              description: "The new daily budget for the ad set in USD.",
            },
            userId: {
              type: "string",
              description: "The ID of the user who owns the ad set.",
            },
          },
          required: ["adSetId", "newBudget", "userId"],
        },
      },
      {
        name: "update_ad_set_targeting",
        description: "Update the audience targeting details of an existing ad set.",
        parameters: {
          type: "object",
          properties: {
            adSetId: {
              type: "string",
              description: "The ID of the ad set to update.",
            },
            newTargetingDetails: {
              type: "object",
              description: "A JSON object specifying the new audience targeting for the ad set (e.g., geo_locations, age_min, age_max, genders, interests).",
              properties: {
                geo_locations: {
                  type: "object",
                  properties: {
                    countries: {
                      type: "array",
                      items: { type: "string" }
                    }
                  }
                },
                age_min: { type: "number" },
                age_max: { type: "number" },
                genders: {
                  type: "array",
                  items: { type: "number" }
                },
                interests: {
                  type: "array",
                  items: { type: "string" }
                }
              },
              required: ["geo_locations"] // Example, adjust as per actual Meta API requirements
            },
            userId: {
              type: "string",
              description: "The ID of the user who owns the ad set.",
            },
          },
          required: ["adSetId", "newTargetingDetails", "userId"],
        },
      },
    ],
  },
];

// Endpoint to handle chat interactions
app.post('/chat', async (req, res) => {
  const { userId, message, conversationHistory } = req.body;

  if (!userId || !message) {
    return res.status(400).json({ error: 'userId and message are required.' });
  }

  try {
    // Retrieve conversation history from Redis
    const historyKey = `chat:history:${userId}`;
    const storedHistory = await redis.get(historyKey);
    let parsedHistory = storedHistory ? JSON.parse(storedHistory) : [];

    // Append new message to history
    parsedHistory.push({ role: "user", parts: [{ text: message }] });

    // Configure safety settings for Gemini
    const safetySettings = [
      {
        category: HarmCategory.HARM_CATEGORY_HARASSMENT,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
    ];

    const chat = model.startChat({
      history: parsedHistory,
      safetySettings,
      tools: tools, // Pass the defined tools to the model
    });

    const result = await chat.sendMessage(message);
    const response = result.response;
    let aiResponseText = '';

    // Check if the model wants to call a function
    const functionCall = response.functionCall();
    if (functionCall) {
      const { name, args } = functionCall;
      console.log(`Gemini requested function call: ${name} with args:`, args);

      let toolResponseData: any;
      let toolResponseName = name; // Store the name of the tool called

      try {
        if (name === 'get_campaign_performance') {
          const { campaignId, userId: reqUserId, level = 'campaign' } = args;
          if (!campaignId || !reqUserId) {
            throw new Error('Missing campaignId or userId for get_campaign_performance.');
          }
          const campaignPerformanceRes = await fetch(`${campaignServiceUrl}/campaigns/${campaignId}/performance?user_id=${reqUserId}&level=${level}`);
          if (!campaignPerformanceRes.ok) {
            const errorData = await campaignPerformanceRes.json();
            throw new Error(`Campaign Service error: ${campaignPerformanceRes.status} - ${errorData.error}`);
          }
          const performanceData = await campaignPerformanceRes.json();

          let formattedPerformance = `Performance data for ${level} with ID ${campaignId}:\n\n`;
          if (Array.isArray(performanceData) && performanceData.length > 0) {
            performanceData.forEach((dataPoint: any) => {
              if (level === 'campaign') {
                formattedPerformance += `  Date: ${dataPoint.date}\n`;
                formattedPerformance += `  Impressions: ${dataPoint.impressions}\n`;
                formattedPerformance += `  Clicks: ${dataPoint.clicks}\n`;
                formattedPerformance += `  Spend: $${parseFloat(dataPoint.spend).toFixed(2)}\n`;
                formattedPerformance += `  CTR: ${(parseFloat(dataPoint.ctr) * 100).toFixed(2)}%\n\n`;
              } else if (level === 'adset') {
                formattedPerformance += `  Ad Set ID (Local): ${dataPoint.adSetId}\n`;
                formattedPerformance += `  Ad Set ID (Meta): ${dataPoint.metaAdSetId}\n`;
                dataPoint.data.forEach((insight: any) => {
                  formattedPerformance += `    Date: ${insight.date}\n`;
                  formattedPerformance += `    Impressions: ${insight.impressions}\n`;
                  formattedPerformance += `    Clicks: ${insight.clicks}\n`;
                  formattedPerformance += `    Spend: $${parseFloat(insight.spend).toFixed(2)}\n`;
                  formattedPerformance += `    CTR: ${(parseFloat(insight.ctr) * 100).toFixed(2)}%\n\n`;
                });
              } else if (level === 'ad') {
                formattedPerformance += `  Ad ID (Local): ${dataPoint.adId}\n`;
                formattedPerformance += `  Ad ID (Meta): ${dataPoint.metaAdId}\n`;
                dataPoint.data.forEach((insight: any) => {
                  formattedPerformance += `    Date: ${insight.date}\n`;
                  formattedPerformance += `    Impressions: ${insight.impressions}\n`;
                  formattedPerformance += `    Clicks: ${insight.clicks}\n`;
                  formattedPerformance += `    Spend: $${parseFloat(insight.spend).toFixed(2)}\n`;
                  formattedPerformance += `    CTR: ${(parseFloat(insight.ctr) * 100).toFixed(2)}%\n\n`;
                });
              }
            });
          } else {
            formattedPerformance = `No performance data found for ${level} with ID ${campaignId}.`;
          }
          toolResponseData = { summary: formattedPerformance, rawData: performanceData };

        } else if (name === 'create_ad_set') {
          const { campaignId, adSetName, budget, targetingDetails, userId: reqUserId } = args;
          if (!campaignId || !adSetName || !budget || !targetingDetails || !reqUserId) {
            throw new Error('Missing required arguments for create_ad_set.');
          }
          const createAdSetRes = await fetch(`${campaignServiceUrl}/adsets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              campaign_id: campaignId,
              name: adSetName,
              budget: budget,
              targeting_details: targetingDetails,
              user_id: reqUserId,
            }),
          });
          if (!createAdSetRes.ok) {
            const errorData = await createAdSetRes.json();
            throw new Error(`Campaign Service error: ${createAdSetRes.status} - ${errorData.error}`);
          }
          const newAdSet = await createAdSetRes.json();
          toolResponseData = { message: `Ad Set '${newAdSet.adSet.name}' created successfully with ID ${newAdSet.adSet.id}. Meta ID: ${newAdSet.adSet.meta_ad_set_id || 'N/A'}.`, adSet: newAdSet.adSet };

        } else if (name === 'update_ad_set_budget') {
          const { adSetId, newBudget, userId: reqUserId } = args;
          if (!adSetId || !newBudget || !reqUserId) {
            throw new Error('Missing required arguments for update_ad_set_budget.');
          }
          const updateAdSetRes = await fetch(`${campaignServiceUrl}/adsets/${adSetId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              budget: newBudget,
              user_id: reqUserId,
            }),
          });
          if (!updateAdSetRes.ok) {
            const errorData = await updateAdSetRes.json();
            throw new Error(`Campaign Service error: ${updateAdSetRes.status} - ${errorData.error}`);
          }
          const updatedAdSet = await updateAdSetRes.json();
          toolResponseData = { message: `Ad Set '${updatedAdSet.name}' budget updated to $${updatedAdSet.budget}.`, adSet: updatedAdSet };

        } else if (name === 'update_ad_set_targeting') {
          const { adSetId, newTargetingDetails, userId: reqUserId } = args;
          if (!adSetId || !newTargetingDetails || !reqUserId) {
            throw new Error('Missing required arguments for update_ad_set_targeting.');
          }
          const updateAdSetRes = await fetch(`${campaignServiceUrl}/adsets/${adSetId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              targeting_details: newTargetingDetails,
              user_id: reqUserId,
            }),
          });
          if (!updateAdSetRes.ok) {
            const errorData = await updateAdSetRes.json();
            throw new Error(`Campaign Service error: ${updateAdSetRes.status} - ${errorData.error}`);
          }
          const updatedAdSet = await updateAdSetRes.json();
          toolResponseData = { message: `Ad Set '${updatedAdSet.name}' targeting updated.`, adSet: updatedAdSet };

        } else {
          aiResponseText = `I don't know how to handle the function "${name}".`;
          toolResponseData = { error: `Unknown function: ${name}` };
        }
      } catch (toolError: any) {
        console.error(`Error calling ${name} tool:`, toolError);
        toolResponseData = { error: toolError.message };
      }

      // Send the function response back to Gemini
      const toolResponse = await chat.sendMessage([
        {
          functionResponse: {
            name: toolResponseName,
            response: toolResponseData,
          },
        },
      ]);
      aiResponseText = toolResponse.response.text();

    } else {
      // If no function call, get the text response
      aiResponseText = response.text();
    }

    // Append AI response to history
    parsedHistory.push({ role: "model", parts: [{ text: aiResponseText }] });

    // Store updated conversation history in Redis
    await redis.set(historyKey, JSON.stringify(parsedHistory));

    // Example: If the user asks to generate an ad, publish a message to RabbitMQ
    if (aiResponseText.toLowerCase().includes('generate ad') || aiResponseText.toLowerCase().includes('create campaign')) {
      if (channel) {
        const adRequest = {
          userId,
          prompt: message, // Or extract more specific details from the conversation
          // Add other relevant campaign details extracted from conversation history
        };
        channel.sendToQueue('ad_generation_requests', Buffer.from(JSON.stringify(adRequest)), { persistent: true });
        console.log(`[x] Sent ad generation request for user ${userId}`);
      } else {
        console.warn('RabbitMQ channel not available. Ad generation request not sent.');
      }
    }

    res.status(200).json({ response: aiResponseText, history: parsedHistory });
  } catch (err: any) {
    console.error('Error in conversational AI:', err);
    res.status(500).json({ error: 'Failed to get AI response.', details: err.message });
  }
});

// Endpoint to clear conversation history
app.post('/clear-history', async (req, res) => {
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ error: 'userId is required.' });
  }
  try {
    await redis.del(`chat:history:${userId}`);
    res.status(200).json({ message: 'Conversation history cleared.' });
  } catch (err: any) {
    console.error('Error clearing history:', err);
    res.status(500).json({ error: 'Failed to clear conversation history.', details: err.message });
  }
});

app.listen(port, () => {
  console.log(`Conversational AI Service listening on port ${port}`);
});
