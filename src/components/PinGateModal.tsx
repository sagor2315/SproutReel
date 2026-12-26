import React, { useEffect, useState } from 'react';
import { ArrowLeft, Delete, KeyRound, Lock, RotateCcw, ShieldAlert, X } from 'lucide-react';
import { hashPin, verifyPin, verifyRecoveryAnswer } from '../utils/cryptoVault';

interface PinGateModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  pinHash: string;
  isDefaultPin: boolean;
  recoveryQuestion?: string;
  recoveryAnswerHash?: string;
  onSuccess: () => void;
  onResetPinLocally: (newPinHash: string) => void;
  onFactoryResetLocalVault: () => Promise<void>;
  onClose: () => void;
}

type ModalMode = 'enter_pin' | 'forgot_recovery' | 'set_new_pin' | 'factory_reset';

function createAdultChallenge(): { prompt: string; answer: number } {
  const a = 12 + Math.floor(Math.random() * 14); // 12..25
  const b = 11 + Math.floor(Math.random() * 9); // 11..19
  const c = 7 + Math.floor(Math.random() * 15); // 7..21
  return {
    prompt: `${a} × ${b} + ${c}`,
    answer: a * b + c,
  };
}

export const PinGateModal: React.FC<PinGateModalProps> = ({
  open,
  title,
  subtitle,
  pinHash,
  isDefaultPin,
  recoveryQuestion,
  recoveryAnswerHash,
  onSuccess,
  onResetPinLocally,
  onFactoryResetLocalVault,
  onClose,
}) => {
  const [mode, setMode] = useState<ModalMode>('enter_pin');
  const [digits, setDigits] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  // Local Forgot Passcode recovery state
  const [recoveryAnswerInput, setRecoveryAnswerInput] = useState('');
  const [challenge, setChallenge] = useState<{ prompt: string; answer: number }>(() =>
    createAdultChallenge()
  );
  const [challengeInput, setChallengeInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [factoryConfirmText, setFactoryConfirmText] = useState('');
  const [resettingVault, setResettingVault] = useState(false);

  const hasSecurityQuestion = Boolean(recoveryQuestion && recoveryAnswerHash);

  useEffect(() => {
    if (!open) {
      setMode('enter_pin');
      setDigits('');
      setError(null);
      setRecoveryAnswerInput('');
      setChallengeInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setFactoryConfirmText('');
    } else {
      setChallenge(createAdultChallenge());
    }
  }, [open]);

  useEffect(() => {
    if (!open || mode !== 'enter_pin') return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (/^[0-9]$/.test(e.key)) {
        handleAppend(e.key);
      } else if (e.key === 'Backspace') {
        setDigits((prev) => prev.slice(0, -1));
        setError(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const handleAppend = async (digit: string) => {
    if (checking || digits.length >= 4) return;
    const next = digits + digit;
    setDigits(next);
    setError(null);

    if (next.length === 4) {
      setChecking(true);
      const valid = await verifyPin(next, pinHash);
      setChecking(false);
      if (valid) {
        setDigits('');
        onSuccess();
      } else {
        setError('Incorrect passcode. Please try again.');
        setTimeout(() => setDigits(''), 350);
      }
    }
  };

  const handleVerifyLocalRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (hasSecurityQuestion && recoveryAnswerHash) {
      if (!recoveryAnswerInput.trim()) {
        setError('Please enter your secret recovery answer.');
        return;
      }
      const ok = await verifyRecoveryAnswer(recoveryAnswerInput, recoveryAnswerHash);
      if (!ok) {
        setError('Incorrect answer. Check spelling or use local factory reset below.');
        return;
      }
      setMode('set_new_pin');
      return;
    }

    // Fallback when no security question was configured yet: local Adult Math Challenge
    if (Number(challengeInput.trim()) !== challenge.answer) {
      setError('Incorrect math answer. Please try again.');
      setChallenge(createAdultChallenge());
      setChallengeInput('');
      return;
    }
    setMode('set_new_pin');
  };

  const handleSaveResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{4}$/.test(newPinInput)) {
      setError('New passcode must be exactly 4 digits.');
      return;
    }
    if (newPinInput !== confirmPinInput) {
      setError('Passcodes do not match. Please enter the same 4 digits twice.');
      return;
    }
    const nextHash = await hashPin(newPinInput);
    onResetPinLocally(nextHash);
    onSuccess();
  };

  const handleFactoryResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (Number(challengeInput.trim()) !== challenge.answer) {
      setError('Incorrect adult math answer.');
      setChallenge(createAdultChallenge());
      setChallengeInput('');
      return;
    }
    if (factoryConfirmText.trim().toUpperCase() !== 'RESET') {
      setError('Type RESET to confirm clearing local encrypted storage.');
      return;
    }
    setResettingVault(true);
    try {
      await onFactoryResetLocalVault();
      onClose();
    } finally {
      setResettingVault(false);
    }
  };

  if (!open) return null;

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-gate-title"
    >
      <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
              {mode === 'enter_pin' ? (
                <Lock className="w-5 h-5" />
              ) : mode === 'factory_reset' ? (
                <ShieldAlert className="w-5 h-5 text-rose-600" />
              ) : (
                <KeyRound className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 id="pin-gate-title" className="text-lg font-bold text-slate-900 leading-tight truncate">
                {mode === 'enter_pin'
                  ? title
                  : mode === 'forgot_recovery'
                    ? 'Local Passcode Reset'
                    : mode === 'set_new_pin'
                      ? 'Set New Passcode'
                      : 'Reset Local Vault'}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {mode === 'enter_pin' ? subtitle : '100% on-device · No server or cloud'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close passcode dialog"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* MODE 1: STANDARD 4-DIGIT PIN ENTRY */}
        {mode === 'enter_pin' && (
          <div className="px-6 pb-6 pt-2">
            {/* PIN dots */}
            <div className="flex items-center justify-center gap-4 my-5" aria-label="Entered passcode digits">
              {[0, 1, 2, 3].map((idx) => {
                const filled = idx < digits.length;
                return (
                  <div
                    key={idx}
                    className={`w-4 h-4 rounded-full transition-all duration-150 ${
                      filled
                        ? 'bg-sky-600 scale-110'
                        : 'bg-slate-200 border border-slate-300'
                    }`}
                  />
                );
              })}
            </div>

            {error ? (
              <p className="text-center text-xs font-medium text-orange-700 bg-orange-50 rounded-xl py-2 px-3 mb-4">
                {error}
              </p>
            ) : isDefaultPin ? (
              <p className="text-center text-xs text-slate-500 mb-4">
                Default passcode is <span className="font-mono font-semibold text-slate-800">1234</span> · Change it in Passcode &amp; Vault
              </p>
            ) : (
              <p className="text-center text-xs text-slate-500 mb-4">
                Enter your 4-digit parent passcode
              </p>
            )}

            <div className="grid grid-cols-3 gap-3">
              {keys.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => handleAppend(k)}
                  className="h-14 rounded-2xl bg-slate-50 hover:bg-sky-50 active:scale-[0.97] border border-slate-200 text-xl font-mono font-semibold text-slate-900 transition-all"
                >
                  {k}
                </button>
              ))}
              <button
                type="button"
                onClick={onClose}
                className="h-14 rounded-2xl text-sm font-semibold text-slate-500 hover:bg-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleAppend('0')}
                className="h-14 rounded-2xl bg-slate-50 hover:bg-sky-50 active:scale-[0.97] border border-slate-200 text-xl font-mono font-semibold text-slate-900 transition-all"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => {
                  setDigits((prev) => prev.slice(0, -1));
                  setError(null);
                }}
                aria-label="Delete last digit"
                className="h-14 rounded-2xl bg-slate-50 hover:bg-slate-100 active:scale-[0.97] border border-slate-200 flex items-center justify-center text-slate-700 transition-all"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 text-center">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setChallenge(createAdultChallenge());
                  setChallengeInput('');
                  setRecoveryAnswerInput('');
                  setMode('forgot_recovery');
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-sky-700 hover:bg-sky-50 transition-colors"
              >
                Forgot Passcode? Reset Locally
              </button>
            </div>
          </div>
        )}

        {/* MODE 2: 100% LOCAL FORGOT PASSCODE RECOVERY */}
        {mode === 'forgot_recovery' && (
          <form onSubmit={handleVerifyLocalRecovery} className="px-6 pb-6 pt-2 space-y-4">
            {hasSecurityQuestion ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Answer your local security question to reset your passcode without losing any channels or profiles.
                </p>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] font-semibold text-slate-500">Security Question</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{recoveryQuestion}</p>
                </div>
                <input
                  type="text"
                  value={recoveryAnswerInput}
                  onChange={(e) => setRecoveryAnswerInput(e.target.value)}
                  placeholder="Type your secret answer"
                  autoFocus
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  No security question is set yet. Solve this local adult math check to reset your parent passcode on this device.
                </p>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
                  <p className="text-[11px] font-semibold text-slate-500">Adult Verification</p>
                  <p className="text-xl font-mono font-bold text-slate-900 mt-1">
                    {challenge.prompt} = ?
                  </p>
                </div>
                <input
                  type="number"
                  inputMode="numeric"
                  value={challengeInput}
                  onChange={(e) => setChallengeInput(e.target.value)}
                  placeholder="Enter exact answer"
                  autoFocus
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            )}

            {error && (
              <p className="text-xs font-medium text-orange-700 bg-orange-50 rounded-xl py-2 px-3">
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('enter_pin');
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
              >
                Verify &amp; Reset Passcode
              </button>
            </div>

            {hasSecurityQuestion && (
              <div className="pt-2 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setChallenge(createAdultChallenge());
                    setChallengeInput('');
                    setFactoryConfirmText('');
                    setMode('factory_reset');
                  }}
                  className="text-xs font-semibold text-rose-700 hover:underline"
                >
                  Forgot security answer too? Factory reset local vault
                </button>
              </div>
            )}
          </form>
        )}

        {/* MODE 3: SET NEW 4-DIGIT PASSCODE AFTER LOCAL VERIFICATION */}
        {mode === 'set_new_pin' && (
          <form onSubmit={handleSaveResetPin} className="px-6 pb-6 pt-2 space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Verified locally. Choose a new 4-digit parent passcode — all your channels and profiles remain intact.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New 4-Digit Passcode
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  autoFocus
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-base font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm New Passcode
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={confirmPinInput}
                  onChange={(e) =>
                    setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="••••"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-base font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>

            {error && (
              <p className="text-xs font-medium text-orange-700 bg-orange-50 rounded-xl py-2 px-3">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold"
            >
              Save New Passcode &amp; Unlock
            </button>
          </form>
        )}

        {/* MODE 4: EMERGENCY LOCAL VAULT FACTORY RESET */}
        {mode === 'factory_reset' && (
          <form onSubmit={handleFactoryResetSubmit} className="px-6 pb-6 pt-2 space-y-4">
            <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3 leading-relaxed">
              This clears local encrypted app data on this device and resets the parent passcode back to <span className="font-mono font-bold">1234</span>. No external server is involved.
            </p>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <p className="text-[11px] font-semibold text-slate-500">Adult Verification</p>
              <p className="text-lg font-mono font-bold text-slate-900 mt-0.5">
                {challenge.prompt} = ?
              </p>
            </div>
            <input
              type="number"
              inputMode="numeric"
              value={challengeInput}
              onChange={(e) => setChallengeInput(e.target.value)}
              placeholder="Enter math answer"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
            />
            <input
              type="text"
              value={factoryConfirmText}
              onChange={(e) => setFactoryConfirmText(e.target.value)}
              placeholder="Type RESET to confirm"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />

            {error && (
              <p className="text-xs font-medium text-orange-700 bg-orange-50 rounded-xl py-2 px-3">
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('forgot_recovery');
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={resettingVault}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{resettingVault ? 'Resetting...' : 'Reset Local Vault'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
