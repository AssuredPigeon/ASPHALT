import React, { createContext, useContext, useState } from 'react';

export interface DrivingDestination {
  lat:  number;
  lon:  number;
  name: string;
}

export type SoundMode = 'narration' | 'alerts' | 'mute';

interface DrivingModeContextType {
  isDriving:       boolean;
  destination:     DrivingDestination | null;
  soundMode:       SoundMode;
  setSoundMode:    (m: SoundMode) => void;
  /** dest es opcional — si no se pasa arranca en modo libre */
  startDriving:    (dest?: DrivingDestination | null) => void;
  stopDriving:     () => void;
  activeTripId:    number | null;
  setActiveTripId: (id: number | null) => void;
}

const DrivingModeContext = createContext<DrivingModeContextType | undefined>(undefined);

export const DrivingModeProvider = ({ children }: { children: React.ReactNode }) => {
  const [isDriving,    setIsDriving]    = useState(false);
  const [destination,  setDestination]  = useState<DrivingDestination | null>(null);
  const [activeTripId, setActiveTripId] = useState<number | null>(null);
  const [soundMode,    setSoundMode]    = useState<SoundMode>('narration');

  const startDriving = (dest?: DrivingDestination | null) => {
    setDestination(dest ?? null);   // null = modo libre
    setIsDriving(true);
  };

  const stopDriving = () => {
    setIsDriving(false);
    setDestination(null);
    setActiveTripId(null);
    setSoundMode('narration');
  };

  return (
    <DrivingModeContext.Provider value={{
      isDriving,
      destination,
      soundMode,
      setSoundMode,
      startDriving,
      stopDriving,
      activeTripId,
      setActiveTripId,
    }}>
      {children}
    </DrivingModeContext.Provider>
  );
};

export const useDrivingMode = () => {
  const ctx = useContext(DrivingModeContext);
  if (!ctx) throw new Error('useDrivingMode must be inside DrivingModeProvider');
  return ctx;
};