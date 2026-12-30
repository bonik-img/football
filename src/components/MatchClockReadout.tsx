import React, { useEffect, useState } from 'react';
import { computeMatchClockSeconds, formatMatchClock } from '../../shared/studioLogic';
import { useStudio } from '../utils/studioContext';

interface MatchClockReadoutProps {
  className?: string;
}

/**
 * Isolated leaf readout so 1Hz match-clock ticking NEVER re-renders the entire dashboard.
 */
export const MatchClockReadout: React.FC<MatchClockReadoutProps> = ({ className = '' }) => {
  const { state, serverTimeOffsetRef } = useStudio();
  const clock = state.scoreboard.clock;

  const [display, setDisplay] = useState(() =>
    formatMatchClock(computeMatchClockSeconds(clock, Date.now() + serverTimeOffsetRef.current)),
  );

  useEffect(() => {
    const sync = () => {
      const sec = computeMatchClockSeconds(clock, Date.now() + serverTimeOffsetRef.current);
      const next = formatMatchClock(sec);
      setDisplay((prev) => (prev === next ? prev : next));
    };
    sync();

    if (clock.status !== 'running') return;
    const timer = window.setInterval(sync, 250);
    return () => window.clearInterval(timer);
  }, [clock, serverTimeOffsetRef]);

  return (
    <span className={`font-mono tabular-nums ${className}`} data-testid="match-clock-readout">
      {display}
    </span>
  );
};
