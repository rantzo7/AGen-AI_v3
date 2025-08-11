import { FacebookAdsApi } from 'facebook-nodejs-business-sdk';

interface MetaErrorResponse {
  error: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
    fbtrace_id: string;
  };
}

// Function to check if an error is a Meta API error and extract details
function isMetaApiError(error: any): error is { response?: { data: MetaErrorResponse; status: number } } {
  return error && error.response && error.response.data && error.response.data.error;
}

// Function to check if the error is a rate limit error
function isRateLimitError(error: any): boolean {
  if (isMetaApiError(error)) {
    const metaError = error.response.data.error;
    // Common Meta API rate limit codes: 4 (Application request limit reached), 17 (User request limit reached), 613 (Calls to this api have exceeded the rate limit)
    return error.response.status === 429 || [4, 17, 613].includes(metaError.code);
  }
  return false;
}

/**
 * Wraps an async function that makes Meta API calls, providing retry logic with exponential backoff for rate limits.
 * @param fn The async function to wrap.
 * @param args Arguments to pass to the wrapped function.
 * @param retries The current retry attempt (internal).
 * @returns The result of the wrapped function or null on persistent error.
 */
export async function metaApiErrorHandler<T>(
  fn: (...args: any[]) => Promise<T>,
  args: any[],
  retries: number = 0
): Promise<T | null> {
  const MAX_RETRIES = 5;
  const BASE_DELAY_MS = 1000; // 1 second

  try {
    return await fn(...args);
  } catch (error: any) {
    if (isRateLimitError(error) && retries < MAX_RETRIES) {
      const delay = BASE_DELAY_MS * Math.pow(2, retries) + Math.random() * 1000; // Exponential backoff + jitter
      console.warn(`Meta API Rate Limit hit. Retrying in ${delay / 1000}ms... (Attempt ${retries + 1}/${MAX_RETRIES})`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return metaApiErrorHandler(fn, args, retries + 1);
    } else if (isMetaApiError(error)) {
      const metaError = error.response.data.error;
      console.error(
        `Meta API Error [Code: ${metaError.code}, Subcode: ${metaError.error_subcode || 'N/A'}, Type: ${metaError.type}, Status: ${error.response.status}]: ${metaError.message}`
      );
      // For non-retriable Meta errors, return null as per existing helper function behavior.
      return null;
    } else {
      console.error('Unexpected Error during Meta API call:', error.message);
      return null;
    }
  }
}
