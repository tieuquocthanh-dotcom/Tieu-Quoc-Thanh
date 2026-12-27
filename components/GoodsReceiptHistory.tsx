
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, onSnapshot, query, orderBy, limit, doc, serverTimestamp, getDocs, runTransaction } from 'firebase/firestore';
import { db, auth } from '../services/firebase';
import { GoodsReceipt, Supplier, PaymentMethod, Warehouse, Product } from '../types';
// Fixed: Added Users to the list of icons imported from lucide-react
import { Loader, XCircle, Search, ListFilter, Check, Minus, RefreshCw, Undo, DollarSign, ArrowUp, ArrowDown, ArrowUpDown, FileText as FileTextIcon, Edit, Calendar as CalendarIcon, Package, X, Eye, Tag, Users, CreditCard, History, User, Camera, TrendingUp, TrendingDown } from 'lucide-react';
import Pagination from './Pagination';
import GoodsReceiptDetailModal from './GoodsReceiptDetailModal';
import GoodsReceiptEditModal from './GoodsReceiptEditModal';
import { DeliveryImageViewerModal } from './DeliveryImageViewerModal';
import InventoryLedger from './InventoryLedger';
import { formatNumber } from '../utils/formatting';
import * as XLSX from 'xlsx';

const toMillis = (val: any): number => {
  if (!val) return 0;
  if (typeof val.toMillis === 'function') {
    try { return val.toMillis(); } catch (e) { /* ignore */ }
  }
  if (typeof val.toDate === 'function') {
    try { return val.toDate().getTime(); } catch (e) { /* ignore */ }
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val.seconds === 'number') {
    return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1000000);
  }
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
};

const toDateSafe = (val: any): Date | null => {
  if (!val) return null;
  if (typeof val.toDate === 'function') {
    try { return val.toDate(); } catch (e) { /* ignore */ }
  }
  if (val instanceof Date) return val;
  if (typeof val.seconds === 'number') {
    return new Date(val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1000000));
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
};

const formatDateSafe = (val: any, formatType: 'date' | 'time' | 'full' = 'full'): string => {
  const d = toDateSafe(val);
  if (!d) return formatType === 'full' ? 'N/A' : '';
  if (formatType === 'date') return d.toLocaleDateString('vi-VN');
  if (formatType === 'time') return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleString('vi-VN');
};

const getInitialEndDate = () => new Date().toISOString().split('T')[0];
const getInitialStartDate = () => {
    const date = new Date();
    date.setDate(date.getDate() - 30); // Mặc định xem 30 ngày
    return date.toISOString().split('T')[0];
};

type SortKey = 'createdAt' | 'paidAt' | 'supplierName' | 'total';
type SortDirection = 'asc' | 'desc';

const GoodsReceiptHistory: React.FC<{ userRole: 'admin' | 'staff' | null }> = ({ userRole }) => {
  const [allReceipts, setAllReceipts] = useState<GoodsReceipt[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [supplierSearchTerm, setSupplierSearchTerm] = useState('');
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);
  const supplierDropdownRef = useRef<HTMLDivElement>(null);
  const supplierInputRef = useRef<HTMLInputElement>(null);

  const [productSearchTerm, setProductSearchTerm] = useState('');
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const productDropdownRef = useRef<HTMLDivElement>(null);
  const productInputRef = useRef<HTMLInputElement>(null);

  const [startDate, setStartDate] = useState(getInitialStartDate);
  const [endDate, setEndDate] = useState(getInitialEndDate);
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'debt'>('all');
  const [invoiceFilter, setInvoiceFilter] = useState<'all' | 'yes' | 'no'>('all');
  
  // Pagination & Sorting
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortConfig, setSortConfig] = useState<{ key: SortKey; direction: SortDirection }>({
      key: 'createdAt',
      direction: 'desc'
  });
  
  const [selectedReceipt, setSelectedReceipt] = useState<GoodsReceipt | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [receiptToEdit, setReceiptToEdit] = useState<GoodsReceipt | null>(null);
  const [isLedgerModalOpen, setIsLedgerModalOpen] = useState(false);
  const [selectedLedgerProductId, setSelectedLedgerProductId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [viewingImageReceiptId, setViewingImageReceiptId] = useState<string | null>(null);
  const [viewingImageInitialIdx, setViewingImageInitialIdx] = useState<number>(0);

  const isAdmin = userRole === 'admin';

  useEffect(() => {
      const fetchAuxData = async () => {
          try {
              const [supSnap, paySnap, wareSnap, prodSnap] = await Promise.all([
                  getDocs(query(collection(db, "suppliers"), orderBy("name"))),
                  getDocs(query(collection(db, "paymentMethods"), orderBy("name"))),
                  getDocs(query(collection(db, "warehouses"), orderBy("name"))),
                  getDocs(query(collection(db, "products"), orderBy("name")))
              ]);
              setSuppliers(supSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Supplier)));
              setPaymentMethods(paySnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as PaymentMethod)));
              setWarehouses(wareSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Warehouse)));
              setProducts(prodSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product)));
          } catch (e) { console.error(e); }
      };
      fetchAuxData();

      const handleClickOutside = (event: MouseEvent) => {
        if (supplierDropdownRef.current && !supplierDropdownRef.current.contains(event.target as Node)) {
            setIsSupplierDropdownOpen(false);
        }
        if (productDropdownRef.current && !productDropdownRef.current.contains(event.target as Node)) {
            setIsProductDropdownOpen(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setLoading(true);
    setTimeout(() => {
        setLoading(true);
    }, 0);
    const q = query(collection(db, "goodsReceipts"), orderBy("createdAt", "desc"), limit(500));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setAllReceipts(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GoodsReceipt)));
      setLoading(false);
    }, (err) => {
      console.error(err);
      setError("Lỗi kết nối dữ liệu.");
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const filteredReceipts = useMemo(() => {
    let result = allReceipts.filter(receipt => {
        if (startDate || endDate) {
            const receiptDate = toDateSafe(receipt.createdAt);
            if (!receiptDate) return false;
            receiptDate.setHours(0, 0, 0, 0);

            if (startDate) {
                const start = new Date(startDate);
                start.setHours(0, 0, 0, 0);
                if (receiptDate < start) return false;
            }
            if (endDate) {
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);
                if (receiptDate > end) return false;
            }
        }

        if (supplierSearchTerm) {
            const lowerTerm = supplierSearchTerm.toLowerCase();
            const matchesName = (receipt.supplierName || '').toLowerCase().includes(lowerTerm);
            const matchesId = receipt.id.toLowerCase().includes(lowerTerm);
            if (!matchesName && !matchesId) return false;
        }

        if (productSearchTerm) {
            const lowerProduct = productSearchTerm.toLowerCase();
            const hasProduct = receipt.items?.some(item => 
                item.productName.toLowerCase().includes(lowerProduct)
            );
            if (!hasProduct) return false;
        }

        if (paymentFilter !== 'all') {
            const isPaid = (receipt.paymentStatus === 'paid' && (receipt.amountPaid === undefined || receipt.amountPaid > 0)) || (receipt.amountPaid && receipt.amountPaid >= (receipt.total || 0) && (receipt.total || 0) > 0);
            if (paymentFilter === 'paid' && !isPaid) return false;
            if (paymentFilter === 'debt' && isPaid) return false;
        }

        if (invoiceFilter !== 'all') {
            const hasInv = receipt.hasInvoice === true;
            if (invoiceFilter === 'yes' && !hasInv) return false;
            if (invoiceFilter === 'no' && hasInv) return false;
        }

        return true;
    });

    result.sort((a, b) => {
        let valA: any = a[sortConfig.key];
        let valB: any = b[sortConfig.key];
        
        if (sortConfig.key === 'createdAt') {
            valA = toMillis(a.createdAt);
            valB = toMillis(b.createdAt);
        } else if (sortConfig.key === 'paidAt') {
            valA = toMillis(a.paidAt);
            valB = toMillis(b.paidAt);
        }

        if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
    });

    return result;
  }, [allReceipts, startDate, endDate, supplierSearchTerm, productSearchTerm, paymentFilter, invoiceFilter, sortConfig]);

  // Compute price change counts per receipt chronologically from already-loaded receipts
  const receiptPriceChanges = useMemo(() => {
    const map: Record<string, { up: number; down: number }> = {};
    if (!isAdmin || allReceipts.length === 0) return map;

    const sortedAsc = [...allReceipts].sort(
      (a, b) => toMillis(a.createdAt) - toMillis(b.createdAt)
    );
    const lastPriceByProduct = new Map<string, number>();

    for (const r of sortedAsc) {
      let up = 0;
      let down = 0;
      const items = Array.isArray(r.items) ? r.items : [];
      const seenUpdates = new Map<string, number>();

      for (const it of items) {
        if (!it.productId) continue;
        const price = Number(it.importPrice || 0);
        if (price <= 0) continue;

        const prev = lastPriceByProduct.get(it.productId);
        if (prev !== undefined && prev > 0) {
          if (price > prev + 0.01) up += 1;
          else if (price < prev - 0.01) down += 1;
        }
        seenUpdates.set(it.productId, price);
      }

      if (up > 0 || down > 0) {
        map[r.id] = { up, down };
      }

      seenUpdates.forEach((p, pid) => {
        lastPriceByProduct.set(pid, p);
      });
    }

    return map;
  }, [allReceipts, isAdmin]);

  const suggestedProducts = useMemo(() => {
    if (!productSearchTerm.trim()) return [];
    const lower = productSearchTerm.toLowerCase();
    return products.filter(p => p.name.toLowerCase().includes(lower)).slice(0, 10);
  }, [products, productSearchTerm]);

  const paginatedReceipts = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredReceipts.slice(startIndex, startIndex + pageSize);
  }, [filteredReceipts, currentPage, pageSize]);

  const requestSort = (key: SortKey) => {
      setSortConfig(prev => ({
          key,
          direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
      }));
      setCurrentPage(1);
  };

  const getSortIcon = (key: SortKey) => {
      if (sortConfig.key !== key) return <ArrowUpDown size={14} className="text-slate-300 ml-1" />;
      return sortConfig.direction === 'asc' 
          ? <ArrowUp size={14} className="text-primary ml-1" /> 
          : <ArrowDown size={14} className="text-primary ml-1" />;
  };

  const togglePaymentStatus = async (receipt: GoodsReceipt) => {
    setUpdatingId(receipt.id);
    try {
        await runTransaction(db, async (transaction) => {
            const receiptRef = doc(db, 'goodsReceipts', receipt.id);
            const shortId = receipt.id.substring(0, 8).toUpperCase();
            
            const isCurrentlyPaid = (receipt.paymentStatus === 'paid' && (receipt.amountPaid === undefined || receipt.amountPaid > 0)) || (receipt.amountPaid && receipt.amountPaid >= (receipt.total || 0) && (receipt.total || 0) > 0);

            if (!isCurrentlyPaid) {
                // Switching from Debt to Paid
                if (!receipt.paymentMethodId) {
                    throw new Error("Phiếu này chưa chọn phương thức thanh toán. Vui lòng bấm 'Sửa' (biểu tượng bút chì) để chọn tài khoản thanh toán.");
                }
                const accRef = doc(db, 'paymentMethods', receipt.paymentMethodId);
                const accSnap = await transaction.get(accRef);
                if (!accSnap.exists()) throw new Error("Tài khoản thanh toán không tồn tại.");
                
                const currentBal = accSnap.data().balance || 0;
                const receiptTotal = receipt.total || 0;
                if (currentBal < receiptTotal) {
                    throw new Error(`Số dư tài khoản "${receipt.paymentMethodName || ''}" (${formatNumber(currentBal)} ₫) không đủ để thanh toán ${formatNumber(receiptTotal)} ₫!`);
                }
                const newBal = currentBal - receiptTotal;
                transaction.update(accRef, { balance: newBal });
                transaction.update(receiptRef, { paymentStatus: 'paid', paidAt: serverTimestamp(), amountPaid: receiptTotal });

                const logRef = doc(collection(db, 'paymentLogs'));
                transaction.set(logRef, {
                    paymentMethodId: receipt.paymentMethodId,
                    paymentMethodName: receipt.paymentMethodName || 'N/A',
                    type: 'withdraw',
                    amount: receiptTotal,
                    balanceAfter: newBal,
                    note: `Thanh toán nợ NCC: ${receipt.supplierName}_ mã ${shortId}`,
                    relatedId: receipt.id,
                    relatedType: 'receipt',
                    createdAt: serverTimestamp(),
                    creatorName: auth.currentUser?.displayName || 'Hệ thống'
                });
            } else {
                // Switching from Paid to Debt
                if (receipt.paymentMethodId) {
                    const accRef = doc(db, 'paymentMethods', receipt.paymentMethodId);
                    const accSnap = await transaction.get(accRef);
                    if (accSnap.exists()) {
                        const currentBal = accSnap.data().balance || 0;
                        const refundAmount = (receipt.amountPaid !== undefined ? receipt.amountPaid : receipt.total) || 0;
                        if (refundAmount > 0) {
                            const newBal = currentBal + refundAmount;
                            transaction.update(accRef, { balance: newBal });

                            const logRef = doc(collection(db, 'paymentLogs'));
                            transaction.set(logRef, {
                                paymentMethodId: receipt.paymentMethodId,
                                paymentMethodName: receipt.paymentMethodName || 'N/A',
                                type: 'deposit',
                                amount: refundAmount,
                                balanceAfter: newBal,
                                note: `Hoàn tiền phiếu nhập (Chuyển sang nợ): ${receipt.supplierName}_ mã ${shortId}`,
                                relatedId: receipt.id,
                                relatedType: 'receipt',
                                createdAt: serverTimestamp(),
                                creatorName: auth.currentUser?.displayName || 'Hệ thống'
                            });
                        }
                    }
                }
                transaction.update(receiptRef, { paymentStatus: 'debt', paidAt: null, amountPaid: 0 });
            }
        });
    } catch (err: any) {
        console.error(err);
        alert("Lỗi: " + (err.message || err));
    } finally {
        setUpdatingId(null);
    }
  };

  const openDetailModal = (receipt: GoodsReceipt) => {
    setSelectedReceipt(receipt);
    setIsDetailModalOpen(true);
  };

  const openEditModal = (receipt: GoodsReceipt) => {
    setReceiptToEdit(receipt);
    setIsEditModalOpen(true);
  };

  const handlePageSizeChange = (newPageSize: number) => {
    setPageSize(newPageSize);
    setCurrentPage(1);
  };

  const totalAmountDisplayed = useMemo(() => filteredReceipts.reduce((acc, curr) => acc + (curr.total || 0), 0), [filteredReceipts]);

  const exportListToExcel = () => {
    if (filteredReceipts.length === 0) {
      alert("Không có dữ liệu để xuất!");
      return;
    }
    const dataToExport = filteredReceipts.map((receipt, index) => {
      const isPaid = (receipt.paymentStatus === 'paid' && (receipt.amountPaid === undefined || receipt.amountPaid > 0)) || (receipt.amountPaid && receipt.amountPaid >= (receipt.total || 0) && (receipt.total || 0) > 0);
      const isPartial = receipt.amountPaid && receipt.amountPaid > 0 && !isPaid;
      const effectivePaid = receipt.amountPaid !== undefined ? receipt.amountPaid : (isPaid ? (receipt.total || 0) : 0);
      const remaining = Math.max(0, (receipt.total || 0) - effectivePaid);

      return {
        STT: index + 1,
        "Mã phiếu": receipt.id.substring(0, 8).toUpperCase(),
        "Ngày nhập": formatDateSafe(receipt.createdAt),
        "Ngày trả": receipt.paidAt ? formatDateSafe(receipt.paidAt) : 'Chưa trả',
        "Nhà cung cấp": receipt.supplierName || 'N/A',
        "Kho nhập": receipt.warehouseName || 'N/A',
        "Tổng tiền (VNĐ)": receipt.total || 0,
        "Đã trả (VNĐ)": effectivePaid,
        "Còn nợ (VNĐ)": remaining,
        "Trạng thái": isPaid ? 'Đã trả đủ' : (isPartial ? 'Trả 1 phần' : 'Ghi nợ'),
        "Hóa đơn đỏ": receipt.hasInvoice ? 'Có' : 'Không',
        "Phương thức thanh toán": receipt.paymentMethodName || 'N/A',
        "Người tạo": receipt.creatorName || 'N/A'
      };
    });

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "LichSuNhapHang");
    XLSX.writeFile(wb, `Lich_Su_Nhap_Hang_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="bg-white p-6 rounded-xl shadow-md space-y-6">
      {(() => {
        const viewingReceipt = viewingImageReceiptId ? allReceipts.find(r => r.id === viewingImageReceiptId) : null;
        return (
          <DeliveryImageViewerModal
            isOpen={!!viewingReceipt}
            onClose={() => setViewingImageReceiptId(null)}
            images={viewingReceipt?.receiptImages || viewingReceipt?.deliveryImages || []}
            initialIndex={viewingImageInitialIdx}
            orderId={viewingReceipt?.id.substring(0, 8).toUpperCase()}
            customerName={viewingReceipt?.supplierName || 'Nhà cung cấp'}
            receiptId={viewingReceipt?.id}
            partnerLabel="Nhà cung cấp"
          />
        );
      })()}
      <GoodsReceiptDetailModal receipt={allReceipts.find(r => r.id === selectedReceipt?.id) || selectedReceipt} isOpen={isDetailModalOpen} onClose={() => setIsDetailModalOpen(false)} userRole={userRole} />
      <GoodsReceiptEditModal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} receipt={allReceipts.find(r => r.id === receiptToEdit?.id) || receiptToEdit} suppliers={suppliers} paymentMethods={paymentMethods} warehouses={warehouses} products={products} />

      {isLedgerModalOpen && (
          <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
              <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] overflow-hidden flex flex-col border border-slate-200">
                  <div className="p-4 bg-slate-900 text-white flex justify-between items-center border-b border-slate-800">
                      <h2 className="text-xl font-black uppercase tracking-tighter flex items-center">
                          <History className="mr-2" size={24} />
                          Truy vết biến động kho
                      </h2>
                      <button onClick={() => setIsLedgerModalOpen(false)} className="hover:bg-slate-700 p-2 rounded-full transition">
                          <X size={24} />
                      </button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-4 bg-slate-50">
                      <InventoryLedger initialProductId={selectedLedgerProductId || 'all'} />
                  </div>
                  <div className="p-4 bg-white border-t border-slate-200 flex justify-end">
                      <button 
                          onClick={() => setIsLedgerModalOpen(false)}
                          className="px-6 py-2 bg-slate-900 text-white rounded-xl font-bold text-xs uppercase hover:bg-slate-800 transition shadow-sm"
                      >
                          Đóng
                      </button>
                  </div>
              </div>
          </div>
      )}

      {/* FILTER PANEL */}
      <div className="space-y-4">
         <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
             <div className="relative" ref={supplierDropdownRef}>
                 <Users className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20}/>
                 <input 
                    ref={supplierInputRef}
                    type="text" 
                    placeholder="Tìm nhà cung cấp..." 
                    value={supplierSearchTerm} 
                    onChange={(e) => { setSupplierSearchTerm(e.target.value); setIsSupplierDropdownOpen(true); setCurrentPage(1); }}
                    onFocus={() => setIsSupplierDropdownOpen(true)}
                    className="w-full pl-10 pr-10 py-2 bg-slate-800 text-white border border-slate-700 rounded-lg focus:ring-2 focus:ring-primary outline-none font-bold placeholder-slate-400"
                 />
                 {supplierSearchTerm && (
                    <button
                        type="button"
                        onClick={() => {
                            setSupplierSearchTerm('');
                            setIsSupplierDropdownOpen(false);
                            setCurrentPage(1);
                            supplierInputRef.current?.focus();
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-red-400 hover:bg-slate-700 rounded-full transition"
                        title="Xóa tìm kiếm nhà cung cấp"
                    >
                        <X size={16} />
                    </button>
                 )}
                 {isSupplierDropdownOpen && supplierSearchTerm && (
                     <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-lg z-50 max-h-60 overflow-y-auto">
                         {suppliers.filter(s => s.name.toLowerCase().includes(supplierSearchTerm.toLowerCase())).map(s => (
                             <button key={s.id} onClick={() => { setSupplierSearchTerm(s.name); setIsSupplierDropdownOpen(false); setCurrentPage(1); }} className="w-full text-left px-4 py-2 hover:bg-slate-100 text-sm font-bold border-b last:border-0 text-slate-900">{s.name}</button>
                         ))}
                     </div>
                 )}
             </div>

             <div className="relative" ref={productDropdownRef}>
                 <Tag className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20}/>
                 <input 
                    ref={productInputRef}
                    type="text" 
                    placeholder="Tìm sản phẩm..." 
                    value={productSearchTerm} 
                    onChange={(e) => { setProductSearchTerm(e.target.value); setIsProductDropdownOpen(true); setCurrentPage(1); }}
                    onFocus={() => setIsProductDropdownOpen(true)}
                    className="w-full pl-10 pr-10 py-2 bg-slate-800 text-white border border-slate-700 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none font-bold placeholder-slate-400"
                 />
                 {productSearchTerm && (
                    <button
                        type="button"
                        onClick={() => {
                            setProductSearchTerm('');
                            setIsProductDropdownOpen(false);
                            setCurrentPage(1);
                            productInputRef.current?.focus();
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-red-400 hover:bg-slate-700 rounded-full transition"
                        title="Xóa tìm kiếm sản phẩm"
                    >
                        <X size={16} />
                    </button>
                 )}
                 {isProductDropdownOpen && productSearchTerm && (
                     <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-xl z-50 max-h-60 overflow-y-auto">
                         {suggestedProducts.map(p => (
                             <button key={p.id} onClick={() => { setProductSearchTerm(p.name); setIsProductDropdownOpen(false); setCurrentPage(1); }} className="w-full text-left px-4 py-2 hover:bg-slate-100 text-sm font-bold border-b last:border-0 text-slate-900">{p.name}</button>
                         ))}
                     </div>
                 )}
             </div>

             <div className="relative">
                <ListFilter className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20}/>
                <select value={paymentFilter} onChange={e => { setPaymentFilter(e.target.value as any); setCurrentPage(1); }} className="w-full pl-10 pr-4 py-2 bg-slate-800 text-white border border-slate-700 rounded-lg focus:ring-2 focus:ring-primary outline-none appearance-none font-bold">
                    <option value="all">Tất cả thanh toán</option>
                    <option value="debt">Công nợ (Chưa trả)</option>
                    <option value="paid">Đã trả tiền</option>
                </select>
             </div>
             <div className="relative">
                <ListFilter className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20}/>
                <select value={invoiceFilter} onChange={e => { setInvoiceFilter(e.target.value as any); setCurrentPage(1); }} className="w-full pl-10 pr-4 py-2 bg-slate-800 text-white border border-slate-700 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none appearance-none font-bold">
                    <option value="all">Tất cả hóa đơn</option>
                    <option value="yes">Có HĐ đỏ</option>
                    <option value="no">Chưa có HĐ</option>
                </select>
             </div>
         </div>

         <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
             <div className="relative flex items-center">
                <CalendarIcon className="absolute left-3 text-slate-400" size={18}/>
                <span className="ml-10 mr-2 text-xs font-black uppercase text-slate-400">Từ:</span>
                <input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); setCurrentPage(1); }} className="flex-1 px-3 py-2 bg-slate-800 text-white border border-slate-700 rounded-lg focus:ring-2 focus:ring-primary outline-none font-bold [color-scheme:dark]"/>
             </div>
             <div className="relative flex items-center">
                <CalendarIcon className="absolute left-3 text-slate-400" size={18}/>
                <span className="ml-10 mr-2 text-xs font-black uppercase text-slate-400">Đến:</span>
                <input type="date" value={endDate} onChange={e => { setEndDate(e.target.value); setCurrentPage(1); }} className="flex-1 px-3 py-2 bg-slate-800 text-white border border-slate-700 rounded-lg focus:ring-2 focus:ring-primary outline-none font-bold [color-scheme:dark]"/>
             </div>
         </div>
      </div>

      {isAdmin && filteredReceipts.length > 0 && (
          <div className="p-4 bg-blue-50 border-2 border-blue-200 rounded-xl flex items-center justify-between shadow-sm flex-wrap gap-4">
              <div className="flex items-center text-blue-800">
                  <DollarSign className="mr-2" size={24}/>
                  <span className="font-black uppercase text-sm tracking-tight">Tổng chi nhập hàng (Kỳ này):</span>
                  <span className="text-2xl font-black text-blue-700 ml-4">{formatNumber(totalAmountDisplayed)} ₫</span>
              </div>
              <button 
                  onClick={exportListToExcel} 
                  className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-bold text-sm shadow-md transition flex items-center"
              >
                  <FileTextIcon size={16} className="mr-2" />
                  Xuất Excel
              </button>
          </div>
      )}

      {/* TABLE */}
      <div className="overflow-x-auto border-2 border-slate-100 rounded-xl">
        {loading ? (
          <div className="p-20 flex justify-center items-center"><Loader className="animate-spin text-primary" size={40} /></div>
        ) : filteredReceipts.length === 0 ? (
          <div className="p-20 text-center text-neutral flex flex-col items-center">
            <Package size={64} className="mb-4 text-slate-200"/>
            <h3 className="text-xl font-bold text-slate-400 uppercase">Không tìm thấy phiếu nhập nào</h3>
            <p className="text-sm">Thử thay đổi bộ lọc hoặc thời gian tìm kiếm.</p>
          </div>
        ) : (
            <table className="w-full text-left">
                <thead className="bg-slate-800 text-white">
                  <tr>
                    <th className="p-4 text-xs font-black uppercase tracking-widest cursor-pointer hover:bg-slate-700 transition" onClick={() => requestSort('createdAt')}>Ngày Nhập {getSortIcon('createdAt')}</th>
                    <th className="p-4 text-xs font-black uppercase tracking-widest cursor-pointer hover:bg-slate-700 transition" onClick={() => requestSort('paidAt')}>Ngày Trả {getSortIcon('paidAt')}</th>
                    <th className="p-4 text-xs font-black uppercase tracking-widest cursor-pointer hover:bg-slate-700 transition" onClick={() => requestSort('supplierName')}>Nhà Cung Cấp {getSortIcon('supplierName')}</th>
                    <th className="p-4 text-xs font-black uppercase tracking-widest">PT Thanh Toán</th>
                    {isAdmin && <th className="p-4 text-xs font-black uppercase tracking-widest text-right cursor-pointer hover:bg-slate-700 transition" onClick={() => requestSort('total')}>Tổng Tiền {getSortIcon('total')}</th>}
                    <th className="p-4 text-xs font-black uppercase tracking-widest text-center">Thanh Toán</th>
                    <th className="p-4 text-xs font-black uppercase tracking-widest text-center">Hóa Đơn</th>
                    <th className="p-4 text-xs font-black uppercase tracking-widest text-center">Ảnh Nhập</th>
                    {isAdmin && <th className="p-4 text-xs font-black uppercase tracking-widest text-center">Người Tạo</th>}
                    <th className="p-4 text-xs font-black uppercase tracking-widest">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedReceipts.map((receipt) => {
                    const isPaid = (receipt.paymentStatus === 'paid' && (receipt.amountPaid === undefined || receipt.amountPaid > 0)) || (receipt.amountPaid && receipt.amountPaid >= (receipt.total || 0) && (receipt.total || 0) > 0);
                    const isPartial = receipt.amountPaid && receipt.amountPaid > 0 && !isPaid;

                    return (
                    <tr key={receipt.id} className="hover:bg-slate-50 transition-colors group">
                      <td className="p-4 text-sm font-bold text-slate-600">
                        {formatDateSafe(receipt.createdAt, 'date')}
                        <div className="text-[10px] font-normal text-slate-400">{formatDateSafe(receipt.createdAt, 'time')}</div>
                      </td>
                      <td className="p-4 text-sm font-bold text-slate-600">
                        {receipt.paidAt ? (
                            <>
                                <div className="font-bold text-slate-900">{formatDateSafe(receipt.paidAt, 'date')}</div>
                                <div className="text-[10px] font-normal text-slate-400">{formatDateSafe(receipt.paidAt, 'time')}</div>
                            </>
                        ) : (
                            <span className="text-red-500 bg-red-50 px-2 py-0.5 rounded text-[11px] font-black border border-red-200 inline-block">Chưa trả</span>
                        )}
                      </td>
                      <td className="p-4 font-black text-dark uppercase text-sm">
                        <div>{receipt.supplierName}</div>
                        {isAdmin && receiptPriceChanges[receipt.id] && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold normal-case">
                            {receiptPriceChanges[receipt.id].up > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-red-700" title="Số dòng sản phẩm tăng giá so với lần nhập trước">
                                <TrendingUp size={12} />
                                {receiptPriceChanges[receipt.id].up} lên giá
                              </span>
                            )}
                            {receiptPriceChanges[receipt.id].up > 0 && receiptPriceChanges[receipt.id].down > 0 && (
                              <span className="text-slate-300">·</span>
                            )}
                            {receiptPriceChanges[receipt.id].down > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700" title="Số dòng sản phẩm giảm giá so với lần nhập trước">
                                <TrendingDown size={12} />
                                {receiptPriceChanges[receipt.id].down} giảm giá
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-4">
                        <span className="inline-flex items-center text-xs font-bold text-slate-600">
                            {receipt.paymentMethodName ? (
                                <><CreditCard size={14} className="mr-1.5 text-slate-400"/> {receipt.paymentMethodName}</>
                            ) : (
                                <span className="text-slate-300 italic">Chưa chọn</span>
                            )}
                        </span>
                      </td>
                      {isAdmin && <td className="p-4 font-black text-green-600 text-right">{formatNumber(receipt.total)} ₫</td>}
                      <td className="p-4 text-center">
                        <span className={`px-2.5 py-1 text-[10px] font-black rounded-full uppercase inline-block shadow-sm ${
                            isPaid 
                                ? 'bg-green-100 text-green-800 border border-green-300' 
                                : isPartial 
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300' 
                                    : 'bg-red-100 text-red-800 border border-red-300'
                        }`}>
                            {isPaid ? 'Đã trả' : (isPartial ? 'Trả 1 phần' : 'Ghi nợ')}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                         <span className={`px-2 py-1 text-[10px] font-black rounded-full uppercase ${receipt.hasInvoice ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-400'}`}>
                            {receipt.hasInvoice ? 'Có HĐ' : 'Chưa HĐ'}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                        {(() => {
                          const imgs = receipt.receiptImages || receipt.deliveryImages || [];
                          return imgs.length > 0 ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setViewingImageInitialIdx(0);
                                  setViewingImageReceiptId(receipt.id);
                                }}
                                className="relative w-9 h-9 rounded-lg overflow-hidden border-2 border-emerald-500 shrink-0 hover:scale-105 transition cursor-pointer shadow-2xs"
                                title="Xem ảnh nhập hàng"
                              >
                                <img src={imgs[0]} alt="Ảnh nhập" className="w-full h-full object-cover" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setViewingImageInitialIdx(0);
                                  setViewingImageReceiptId(receipt.id);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black uppercase flex items-center gap-1 shadow-xs transition cursor-pointer"
                              >
                                <Camera size={12} />
                                <span>Xem ảnh ({imgs.length})</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setViewingImageInitialIdx(0);
                                setViewingImageReceiptId(receipt.id);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-600 text-slate-600 hover:text-white border border-slate-200 text-[11px] font-black uppercase inline-flex items-center gap-1 transition cursor-pointer"
                              title="Chụp hoặc tải ảnh nhập hàng lên cho phiếu này"
                            >
                              <Camera size={12} />
                              <span>+ Chụp / Up ảnh</span>
                            </button>
                          );
                        })()}
                      </td>
                      {isAdmin && <td className="p-4 text-center">
                          <span className="inline-flex items-center text-[10px] font-black bg-emerald-50 text-emerald-800 px-2 py-1 rounded-full border border-emerald-200 uppercase">
                              <User size={12} className="mr-1"/> {receipt.creatorName || 'Hệ thống'}
                          </span>
                      </td>}
                      <td className="p-4">
                        <div className="flex items-center space-x-1">
                            {isAdmin && (receipt.paymentStatus === 'debt' ? (
                                <button onClick={() => togglePaymentStatus(receipt)} disabled={updatingId === receipt.id} className="p-2 text-green-600 hover:bg-green-100 rounded-lg transition" title="Xác nhận đã trả tiền">
                                    {updatingId === receipt.id ? <RefreshCw size={16} className="animate-spin" /> : <Check size={18} />}
                                </button>
                            ) : (
                                <button onClick={() => togglePaymentStatus(receipt)} disabled={updatingId === receipt.id} className="p-2 text-orange-600 hover:bg-orange-100 rounded-lg transition" title="Hủy xác nhận trả (Chuyển về nợ)">
                                    {updatingId === receipt.id ? <RefreshCw size={16} className="animate-spin" /> : <Undo size={18} />}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => {
                                    setViewingImageInitialIdx(0);
                                    setViewingImageReceiptId(receipt.id);
                                }}
                                className={`p-2 rounded-lg transition cursor-pointer ${
                                    (receipt.receiptImages || receipt.deliveryImages || []).length > 0
                                        ? 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100'
                                        : 'text-slate-500 hover:bg-emerald-50 hover:text-emerald-600'
                                }`}
                                title="Xem / Tải ảnh nhập hàng"
                            >
                                <Camera size={18} />
                            </button>
                            <button onClick={() => openEditModal(receipt)} className="p-2 text-blue-600 hover:bg-blue-100 rounded-lg transition" title="Chỉnh sửa"><Edit size={18} /></button>
                            <button onClick={() => openDetailModal(receipt)} className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition" title="Xem chi tiết"><Eye size={18} /></button>
                            <button 
                                onClick={() => {
                                    // If multiple products, we can't pre-filter easily without a specific product selection
                                    // But we can open the ledger and let the user choose
                                    setSelectedLedgerProductId('all');
                                    setIsLedgerModalOpen(true);
                                }} 
                                className="p-2 text-purple-600 hover:bg-purple-100 rounded-lg transition" 
                                title="Truy vết tồn kho"
                            >
                                <History size={18} />
                            </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
        )}
      </div>

      <Pagination 
        currentPage={currentPage} 
        pageSize={pageSize} 
        totalItems={filteredReceipts.length} 
        onPageChange={setCurrentPage} 
        onPageSizeChange={handlePageSizeChange} 
      />
    </div>
  );
};

export default GoodsReceiptHistory;
