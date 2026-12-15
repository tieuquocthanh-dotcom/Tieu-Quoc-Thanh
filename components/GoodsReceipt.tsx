
import React, { useEffect, useMemo } from 'react';
import { Archive, History, Table, GitCommit } from 'lucide-react';
import CreateGoodsReceipt from './CreateGoodsReceipt';
import InventoryMatrix from './InventoryMatrix';
import GoodsReceiptHistory from './GoodsReceiptHistory';
import TransferHistory from './TransferHistory';
import RefreshButton from './RefreshButton';
import MultiTabWorkspace, { WorkspaceTabItem } from './MultiTabWorkspace';
import { User } from 'firebase/auth';

type GoodsReceiptView = 'create' | 'inventory' | 'history' | 'transfers';

const GoodsReceiptPage: React.FC<{ 
    userRole: 'admin' | 'staff' | null, 
    user: User | null,
    onMarkAsRead?: () => void 
}> = ({ userRole, user, onMarkAsRead }) => {
    useEffect(() => {
        onMarkAsRead?.();
    }, []);

    const isAdmin = userRole === 'admin';

    const tabs = useMemo<WorkspaceTabItem<GoodsReceiptView>[]>(() => {
        const list: WorkspaceTabItem<GoodsReceiptView>[] = [
            { id: 'create', label: 'Nhập Hàng', icon: <Archive size={16} /> },
            { id: 'inventory', label: 'Tồn Kho', icon: <Table size={16} /> },
        ];
        if (isAdmin) {
            list.push({ id: 'history', label: 'Lịch Sử Nhập', icon: <History size={16} /> });
        }
        list.push({ id: 'transfers', label: 'Lịch Sử Chuyển', icon: <GitCommit size={16} /> });
        return list;
    }, [isAdmin]);

    return (
        <MultiTabWorkspace<GoodsReceiptView>
            storageKey="goodsReceipt_workspace"
            defaultTab="create"
            tabs={tabs}
            headerLeft={
                <>
                    <h1 className="text-2xl sm:text-3xl font-black text-dark uppercase tracking-tighter">Nhập Hàng & Kho</h1>
                    <RefreshButton targetView="goodsReceipt" label="Nhập Hàng" size="sm" />
                </>
            }
            renderTab={(tabId, { isCompactPane, switchTab }) => {
                if (tabId === 'create') {
                    return <CreateGoodsReceipt userRole={userRole} user={user} isCompactPane={isCompactPane} />;
                }
                if (tabId === 'inventory') {
                    return <InventoryMatrix user={user} onSwitchTab={switchTab} />;
                }
                if (isAdmin && tabId === 'history') {
                    return <GoodsReceiptHistory userRole={userRole} />;
                }
                return <TransferHistory userRole={userRole} />;
            }}
        />
    );
};


export default GoodsReceiptPage;
