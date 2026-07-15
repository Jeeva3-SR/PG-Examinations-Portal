import { createContext, useContext } from 'react';

export const RoomDesignerContext = createContext(null);

export const useRoomDesignerContext = () => {
  const ctx = useContext(RoomDesignerContext);
  if (!ctx) {
    throw new Error('useRoomDesignerContext must be used within RoomDesigner');
  }
  return ctx;
};
