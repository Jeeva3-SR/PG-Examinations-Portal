import React from 'react';
import { useRoomDesignerContext } from './RoomDesignerContext';
import RoomDesignerPrintHeader from './components/RoomDesignerPrintHeader';
import RoomDesignerToolbar from './components/RoomDesignerToolbar';
import RoomDesignerHistoryBar from './components/RoomDesignerHistoryBar';
import RoomDesignerFeedback from './components/RoomDesignerFeedback';
import RoomDesignerLeftSidebar from './components/RoomDesignerLeftSidebar';
import RoomDesignerCanvas from './components/RoomDesignerCanvas';
import RoomDesignerRightSidebar from './components/RoomDesignerRightSidebar';
import RoomDesignerContextMenu from './components/RoomDesignerContextMenu';
import RoomDesignerSetupModal from './components/RoomDesignerSetupModal';
import RoomDesignerTemplateModal from './components/RoomDesignerTemplateModal';
import RoomDesignerPrintStyles from './components/RoomDesignerPrintStyles';

export default function RoomDesignerLayout() {
  const { contextMenu, setSelectedElementIds, setSelectedRange } = useRoomDesignerContext();

  return (
    <div
      className="flex flex-col gap-4 print:p-0"
      onClick={() => {
        if (!contextMenu) {
          setSelectedElementIds([]);
          setSelectedRange(null);
        }
      }}
    >
      <RoomDesignerPrintHeader />
      <RoomDesignerToolbar />
      <RoomDesignerHistoryBar />
      <RoomDesignerFeedback />

      <div className="flex gap-4 print:block min-w-0 overflow-x-auto">
        <RoomDesignerLeftSidebar />
        <RoomDesignerCanvas />
        <RoomDesignerRightSidebar />
      </div>

      <RoomDesignerContextMenu />
      <RoomDesignerSetupModal />
      <RoomDesignerTemplateModal />
      <RoomDesignerPrintStyles />
    </div>
  );
}
