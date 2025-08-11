import React, { useState } from 'react';
import { X, Loader2 } from 'lucide-react'; // Import Loader2 for loading spinner

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: () => void;
}

const OnboardingModal: React.FC<OnboardingModalProps> = ({ isOpen, onClose, onComplete }) => {
  const [step, setStep] = useState(1);
  const [connectingMeta, setConnectingMeta] = useState(false);
  const [selectingAdAccount, setSelectingAdAccount] = useState(false);
  const totalSteps = 4;

  if (!isOpen) return null;

  const handleNext = () => {
    if (step < totalSteps) {
      setStep(step + 1);
    } else {
      onComplete();
      onClose();
    }
  };

  const handleConnectMeta = async () => {
    setConnectingMeta(true);
    console.log('Initiating Meta OAuth flow via backend...');
    // Simulate API call to backend to start Meta OAuth
    // In a real app, this would redirect to Meta's OAuth page,
    // and the backend would handle the callback and token exchange.
    // For now, we simulate a successful connection after a delay.
    try {
      // Simulate a fetch call to a backend endpoint
      await new Promise(resolve => setTimeout(resolve, 2000)); // Simulate network delay
      console.log('Meta account connected successfully (simulated).');
      handleNext(); // Move to the next step after simulated connection
    } catch (error) {
      console.error('Failed to connect Meta account (simulated error):', error);
      // Handle error, e.g., show an error message to the user
    } finally {
      setConnectingMeta(false);
    }
  };

  const handleSelectAdAccount = async (account: string) => {
    setSelectingAdAccount(true);
    console.log('Attempting to save selected Ad Account:', account);
    // Simulate API call to backend to save selected ad account
    try {
      await new Promise(resolve => setTimeout(resolve, 1500)); // Simulate network delay
      console.log('Selected Ad Account saved successfully (simulated):', account);
      handleNext(); // Move to the next step after simulated save
    } catch (error) {
      console.error('Failed to save ad account (simulated error):', error);
      // Handle error
    } finally {
      setSelectingAdAccount(false);
    }
  };

  const renderStepContent = () => {
    switch (step) {
      case 1:
        return (
          <div className="text-center">
            <h3 className="text-2xl font-bold text-primary-text mb-4">Welcome to Your Dashboard!</h3>
            <p className="text-secondary-text">Let's get you set up to create your first campaign.</p>
          </div>
        );
      case 2:
        return (
          <div className="text-center">
            <h3 className="text-2xl font-bold text-primary-text mb-4">Connect Your Meta Account</h3>
            <p className="text-secondary-text mb-6">
              To manage your campaigns, please connect your Meta (Facebook/Instagram) advertising account.
            </p>
            <button
              onClick={handleConnectMeta}
              disabled={connectingMeta}
              className="bg-blue-600 text-white py-3 px-6 rounded-md text-lg font-semibold hover:bg-blue-700 transition duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center mx-auto"
            >
              {connectingMeta ? (
                <>
                  <Loader2 className="animate-spin mr-2" size={20} /> Connecting...
                </>
              ) : (
                'Connect your Meta Account'
              )}
            </button>
          </div>
        );
      case 3:
        return (
          <div className="text-center">
            <h3 className="text-2xl font-bold text-primary-text mb-4">Select Your Ad Account</h3>
            <p className="text-secondary-text mb-6">
              Choose the Meta Ad Account you'd like to use for your campaigns.
            </p>
            <div className="w-full max-w-xs mx-auto">
              <select
                className="w-full px-4 py-2 border border-gray-300 rounded-md bg-input-background text-primary-text focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                onChange={(e) => handleSelectAdAccount(e.target.value)}
                defaultValue="account1" // Auto-select if only one
                disabled={selectingAdAccount}
              >
                <option value="account1">Meta Ad Account 1 (Auto-selected)</option>
                <option value="account2">Meta Ad Account 2</option>
                <option value="account3">Meta Ad Account 3</option>
              </select>
              {selectingAdAccount && (
                <p className="text-sm text-secondary-text mt-2 flex items-center justify-center">
                  <Loader2 className="animate-spin mr-2" size={16} /> Saving selection...
                </p>
              )}
            </div>
          </div>
        );
      case 4:
        return (
          <div className="text-center">
            <h3 className="text-2xl font-bold text-success-green mb-4">Setup Complete! 🎉</h3>
            <p className="text-secondary-text mb-6">
              Your Meta account is successfully connected. You're all set to launch your first campaign!
            </p>
            <button
              onClick={handleNext}
              className="bg-green-600 text-white py-3 px-6 rounded-md text-lg font-semibold hover:bg-green-700 transition duration-200"
            >
              Create Your First Campaign
            </button>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-container p-8 rounded-lg shadow-xl w-full max-w-2xl relative">
        <button onClick={onClose} className="absolute top-4 right-4 text-secondary-text hover:text-primary-text">
          <X size={24} />
        </button>
        <div className="mb-6">
          <div className="flex justify-between text-sm font-medium text-secondary-text mb-2">
            <span>Step {step} of {totalSteps}</span>
            <span>
              {step === 1 && 'Welcome'}
              {step === 2 && 'Connect Meta Account'}
              {step === 3 && 'Select Ad Account'}
              {step === 4 && 'Success'}
            </span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2.5">
            <div
              className="bg-blue-600 h-2.5 rounded-full transition-all duration-300"
              style={{ width: `${(step / totalSteps) * 100}%` }}
            ></div>
          </div>
        </div>
        {renderStepContent()}
        {step < totalSteps && step !== 2 && step !== 3 && step !== 4 && ( // Hide next button for Meta connect, Select Ad Account, and Success steps
          <div className="flex justify-end mt-8">
            <button
              onClick={handleNext}
              className="bg-blue-600 text-white py-2 px-5 rounded-md hover:bg-blue-700 transition duration-200"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default OnboardingModal;
