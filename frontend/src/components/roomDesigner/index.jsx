import { useRoomDesigner } from './useRoomDesigner';
import { RoomDesignerContext } from './RoomDesignerContext';
import RoomDesignerLayout from './RoomDesignerLayout';

export default function RoomDesigner({ room, onRoomUpdate }) {
  const designer = useRoomDesigner(room, onRoomUpdate);

  return (
    <RoomDesignerContext.Provider value={designer}>
      <RoomDesignerLayout />
    </RoomDesignerContext.Provider>
  );
}
