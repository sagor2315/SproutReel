import React from 'react';
import { Lock, MoonStar, Clock } from 'lucide-react';
import { ARTWORK } from '../data/seedData';
import { ChildProfile } from '../types';
import { ChildAvatar } from './ChildAvatar';

interface TimeLimitLockScreenProps {
  child: ChildProfile;
  reason: 'daily_limit' | 'bedtime';
  onRequestParentUnlock: () => void;
  onSwitchChild: () => void;
  hasOtherChildren: boolean;
}

export const TimeLimitLockScreen: React.FC<TimeLimitLockScreenProps> = ({
  child,
  reason,
  onRequestParentUnlock,
  onSwitchChild,
  hasOtherChildren,
}) => {
  return (
    <div className="fixed inset-0 z-40 bg-slate-950 flex items-center justify-center p-4">
      <div className="relative w-full max-w-lg rounded-3xl overflow-hidden border border-slate-800 shadow-2xl bg-slate-900">
        <div className="relative h-64 sm:h-72 w-full overflow-hidden">
          <img
            src={ARTWORK.bedtime}
            alt="Sleepy fox and owl resting beside a warm lantern"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/45 to-transparent" />
          <div className="absolute bottom-4 left-6 right-6 flex items-center gap-3">
            <ChildAvatar avatarId={child.avatarId} size="lg" />
            <div>
              <p className="text-sm font-medium text-amber-300 flex items-center gap-1.5">
                {reason === 'bedtime' ? (
                  <>
                    <MoonStar className="w-4 h-4" />
                    <span>Quiet Bedtime Hours</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4" />
                    <span>Daily Screen Time Finished</span>
                  </>
                )}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-white">
                Great job today, {child.name}!
              </h1>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <p className="text-base text-slate-300 leading-relaxed">
            {reason === 'bedtime'
              ? 'SproutReel is resting for the night so everyone can get cozy sleep. Videos will wake up again tomorrow morning.'
              : `${child.name} finished all ${child.dailyLimitMinutes} minutes of safe video time for today. Time to stretch, play with toys, or read a picture book!`}
          </p>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onRequestParentUnlock}
              className="flex-1 min-h-[52px] px-5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap"
            >
              <Lock className="w-4 h-4" />
              <span>Parent Unlock (+15 min)</span>
            </button>
            {hasOtherChildren && (
              <button
                type="button"
                onClick={onSwitchChild}
                className="min-h-[52px] px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Lock className="w-4 h-4 text-slate-400" />
                <span>Switch Child (Parent PIN)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
