
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, onSnapshot, writeBatch, doc, serverTimestamp, query, orderBy, increment, setDoc, Timestamp, where, addDoc, limit, getDocs, updateDoc, deleteDoc, runTransaction, collectionGroup, arrayUnion } from 'firebase/firestore';
import { db, auth } from '../services/firebase';
import { Product, Supplier, GoodsReceiptItem, Warehouse, PaymentMethod, Manufacturer, GoodsReceipt, PlannedOrder, ChinaImport } from '../types';
import { Archive, Plus, Minus, X, CheckCircle, Loader, XCircle, Search, Users, Package, CreditCard, History, Calendar, ArrowUpCircle, ArrowDownCircle, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, FileCheck2, PlusCircle, Wallet, Download, TrendingUp, TrendingDown, AlertCircle, AlertTriangle, Info, ExternalLink, Tag, ClipboardList, Maximize2, Minimize2, Banknote, FileText, Eye, Trash2, Save, Edit, Plane, Truck , Sparkles, Camera } from 'lucide-react';
import { formatNumber, parseNumber, getLocalYYYYMMDD } from '../utils/formatting';
import GoodsReceiptDetailModal from './GoodsReceiptDetailModal';
import GoodsReceiptEditModal from './GoodsReceiptEditModal';
import { DeliveryImageViewerModal, DeliveryImageUploadSection, ReceiptCardDeliveryImageBar } from './DeliveryImageViewerModal';
import PriceComparisonModal from './PriceComparisonModal';
import HighPriceWarningModal, { HighPriceWarningData } from './HighPriceWarningModal';
import StandardPriceDiffModal, { PriceDiffItem } from './StandardPriceDiffModal';
import InventoryLedger from './InventoryLedger';
import StockStatusBadge from './StockStatusBadge';
import { ProductModal } from './ProductManagement';
import { SupplierModal } from './SupplierManagement';
import { SupplierBankSelector } from './SupplierBankSelector';
import { User } from 'firebase/auth';
import { searchVietnameseMatch } from '../utils/vietnameseSearch';

// Add missing getTodayString helper function
const getTodayString = () => getLocalYYYYMMDD();

// Helper kiểm tra một đơn nhập hàng có phải ban đầu nhập nợ hoặc hiện tại đang nợ NCC không
// (Bao gồm trường hợp nhập nợ rồi sau đó mới trả tiền trong ngày hoặc qua phần thanh toán nợ)
export const isReceiptOriginallyOrCurrentlyDebt = (receipt: any): boolean => {
  if (!receipt) return false;
  if (receipt.wasOriginallyDebt === true || receipt.isDebt === true || receipt.originalDebt === true) return true;
  if (receipt.paymentStatus === 'debt' || receipt.status === 'debt') return true;
  const total = Number(receipt.total ?? receipt.finalAmount ?? receipt.totalAmount ?? 0);
  const amountPaid = Number(receipt.amountPaid ?? 0);
  if (total > 0 && amountPaid < total) return true;
  if (receipt.paidAt) return true;
  if (typeof receipt.paymentMethodName === 'string' && receipt.paymentMethodName.includes('+')) return true;
  if (Array.isArray(receipt.paymentHistory) && receipt.paymentHistory.length > 1) return true;
  if (Array.isArray(receipt.paymentHistory) && receipt.paymentHistory.length > 0) {
    const debtKeywords = ['nợ', 'thu nợ', 'trả nợ', 'thanh toán nợ', 'công nợ'];
    const hasDebtNote = receipt.paymentHistory.some((e: any) => debtKeywords.some(k => (e.note || '').toLowerCase().includes(k)));
    if (hasDebtNote) return true;
    const histDate = receipt.paymentHistory[0]?.date?.toMillis ? receipt.paymentHistory[0].date.toMillis() : (receipt.paymentHistory[0]?.date ? new Date(receipt.paymentHistory[0].date).getTime() : null);
    const createDate = receipt.createdAt?.toMillis ? receipt.createdAt.toMillis() : (receipt.createdAt ? new Date(receipt.createdAt).getTime() : null);
    if (histDate && createDate && (histDate - createDate > 30000)) return true;
  }
  const note = ((receipt.note || '') + ' ' + (receipt.notes || '')).toLowerCase();
  if (note.includes('ghi nợ') || note.includes('công nợ') || note.includes('nhập nợ') || note.includes('mua nợ')) return true;
  return false;
};

const NumericInput: React.FC<{
    value: number;
    onChange: (val: number) => void;
    className?: string;
    placeholder?: string;
    onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
    onBlur?: () => void;
    onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
    isCurrency?: boolean;
    autoFocus?: boolean;
}> = ({ value, onChange, className, placeholder, onFocus, onBlur, onKeyDown, isCurrency = true, autoFocus = false }) => {
    const [localValue, setLocalValue] = useState(isCurrency ? formatNumber(value) : value.toString());
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (autoFocus && inputRef.current) {
            inputRef.current.focus();
        }
    }, [autoFocus]);

    useEffect(() => {
        const parsedLocal = parseNumber(localValue);
        if (value !== parsedLocal) {
             setLocalValue(isCurrency ? formatNumber(value) : value.toString());
        }
    }, [value, isCurrency, localValue]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        setLocalValue(raw);
        onChange(parseNumber(raw));
    };

    const handleBlur = (e?: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseNumber(localValue);
        setLocalValue(isCurrency ? formatNumber(parsed) : parsed.toString());
        if (onBlur) onBlur();
    };

    return (
        <input
            ref={inputRef}
            type="text"
            inputMode={isCurrency ? "numeric" : "decimal"}
            value={localValue}
            placeholder={placeholder}
            className={className}
            onFocus={(e) => {
                if (value === 0) setLocalValue("");
                onFocus?.(e);
            }}
            onChange={handleChange}
            onBlur={handleBlur}
            onKeyDown={(e) => {
                if (e.key === 'Enter') handleBlur();
                onKeyDown?.(e);
            }}
        />
    );
};

const Toast: React.FC<{ message: string; type: 'error' | 'success'; onClose: () => void; duration?: number }> = ({ message, type, onClose, duration }) => {
    useEffect(() => {
        const time = duration !== undefined ? duration : (type === 'success' ? 1000 : 3000);
        const timer = setTimeout(onClose, time);
        return () => clearTimeout(timer);
    }, [onClose, duration, type]);
    return (
        <div className={`fixed top-10 left-1/2 -translate-x-1/2 z-[200] flex items-center p-5 rounded-2xl shadow-2xl border-2 animate-fade-in-down ${type === 'error' ? 'bg-red-50 border-red-600 text-red-700' : 'bg-green-50 border-green-600 text-green-700'}`}>
            {type === 'error' ? <XCircle className="mr-3 shrink-0" size={24} /> : <CheckCircle className="mr-3 shrink-0" size={24} />}
            <span className="font-black uppercase text-sm">{message}</span>
            <button onClick={onClose} className="ml-4 hover:opacity-70"><X size={18} /></button>
        </div>
    );
};

interface ReceiptItem extends GoodsReceiptItem {
  originalImportPrice: number;
  updateImportPrice: boolean;
  comboItems?: any[];
}

const ImportProductCard: React.FC<{
    product: Product;
    lastSupplierPrice?: number; 
    detailedInventory: Record<string, Record<string, number>>;
    warehouses: Warehouse[];
    marketPriceInfo?: {
        minPrice: number;
        cheapestSupplierName: string;
        cheapestSupplierId: string;
        cheapestDate?: Date;
        suppliers: {
            supplierId: string;
            supplierName: string;
            lastPrice: number;
            minPrice: number;
            lastDate?: Date;
        }[];
    };
    selectedSupplierId?: string;
    onAdd: (product: Product, quantity: number, importPrice: number, keepSearch?: boolean) => void;
    onUpdateImportPrice?: (productId: string, price: number) => Promise<void>;
    onCompare?: (product: Product) => void;
    onTrace?: (product: Product) => void;
    userRole: 'admin' | 'staff' | null;
}> = ({ product, lastSupplierPrice, detailedInventory, warehouses, marketPriceInfo, selectedSupplierId, onAdd, onUpdateImportPrice, onCompare, onTrace, userRole }) => {
    const initialPrice = lastSupplierPrice !== undefined ? lastSupplierPrice : product.importPrice;
    const [inputQty, setInputQty] = useState(1);
    const [inputImportPrice, setInputImportPrice] = useState(initialPrice);
    const [isSaving, setIsSaving] = useState(false);
    const isAdmin = userRole === 'admin';

    useEffect(() => { setInputImportPrice(initialPrice); }, [initialPrice, product.id]);

    const handleSaveBasePrice = async () => {
        if (!onUpdateImportPrice) return;
        setIsSaving(true);
        try {
            await onUpdateImportPrice(product.id, inputImportPrice);
        } finally {
            setIsSaving(false);
        }
    };

    // Get inventory for the first 3 warehouses
    const productInventory = detailedInventory[product.id] || {};
    const totalStock = Object.values(productInventory).reduce((sum, v) => sum + (v || 0), 0);
    const topWarehouses = warehouses.slice(0, 3);

    // Kiểm tra chênh lệch giá để cảnh báo trực quan
    const hasPriceIncreaseFromLast = lastSupplierPrice !== undefined && lastSupplierPrice > 0 && inputImportPrice > lastSupplierPrice;
    const priceIncreaseDiff = hasPriceIncreaseFromLast && lastSupplierPrice ? inputImportPrice - lastSupplierPrice : 0;
    const priceIncreasePercent = hasPriceIncreaseFromLast && lastSupplierPrice ? (priceIncreaseDiff / lastSupplierPrice) * 100 : 0;

    // Kiểm tra chênh lệch so với giá vốn chuẩn của sản phẩm (cả đắt hơn và rẻ hơn)
    const hasBasePriceDiff = product.importPrice > 0 && inputImportPrice !== product.importPrice;
    const isBasePriceCheaper = product.importPrice > 0 && inputImportPrice < product.importPrice;
    const isBasePriceHigher = product.importPrice > 0 && inputImportPrice > product.importPrice;
    const basePriceDiff = hasBasePriceDiff ? Math.abs(inputImportPrice - product.importPrice) : 0;
    const basePriceDiffPercent = hasBasePriceDiff && product.importPrice > 0 ? (basePriceDiff / product.importPrice) * 100 : 0;

    const otherCheapestSupplier = useMemo(() => {
        if (!marketPriceInfo || !marketPriceInfo.suppliers || marketPriceInfo.suppliers.length === 0) return null;
        const candidates = marketPriceInfo.suppliers.filter(s => s.supplierId !== selectedSupplierId && s.minPrice < inputImportPrice);
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => a.minPrice - b.minPrice);
        const best = candidates[0];
        return {
            supplierName: best.supplierName,
            price: best.minPrice,
            difference: inputImportPrice - best.minPrice,
            date: best.lastDate
        };
    }, [marketPriceInfo, selectedSupplierId, inputImportPrice]);

    const isHighPrice = hasPriceIncreaseFromLast || !!otherCheapestSupplier || isBasePriceHigher || hasBasePriceDiff;

    return (
        <div className={`bg-white border rounded-xl p-3 hover:shadow-md transition-all duration-200 flex flex-col justify-between relative group h-full shadow-2xs ${
            hasBasePriceDiff
                ? (isBasePriceCheaper
                    ? 'border-emerald-400 ring-1 ring-emerald-200 hover:border-emerald-500 bg-emerald-50/15'
                    : 'border-rose-400 ring-1 ring-rose-200 hover:border-rose-500')
                : hasPriceIncreaseFromLast
                ? 'border-rose-400 ring-1 ring-rose-200 hover:border-rose-500'
                : otherCheapestSupplier
                ? 'border-sky-300 ring-1 ring-sky-100 hover:border-sky-400'
                : 'border-slate-200/90 hover:border-primary/50'
        }`}>
            {product.isCombo && (
                <div className="absolute top-0 left-0 bg-blue-600 text-white text-[8px] px-2 py-0.5 rounded-br-lg font-bold z-10 uppercase shadow-2xs">COMBO</div>
            )}
            {/* Header: Product Name + Action Buttons */}
            <div className="mb-1.5 mt-0.5 flex justify-between items-start gap-1">
                <div 
                    className="font-bold text-slate-900 leading-tight text-[12px] flex-1 min-w-0 pr-1 break-words whitespace-normal"
                    title={product.name}
                >
                    {product.name}
                    {product.shortName && (
                        <span className="ml-1.5 px-1.5 py-0.5 bg-amber-100 text-amber-900 text-[10px] font-bold rounded border border-amber-300/80 inline-block">
                            {product.shortName}
                        </span>
                    )}
                </div>

                {!product.isCombo && (
                    <div className="flex gap-1 shrink-0">
                        {isAdmin && (
                            <button 
                                onClick={handleSaveBasePrice} 
                                disabled={isSaving}
                                className={`p-1.5 rounded-lg transition-all shadow-2xs flex items-center justify-center h-6 w-6 ${
                                    hasBasePriceDiff
                                        ? (isBasePriceCheaper
                                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white ring-2 ring-emerald-300'
                                            : 'bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-300')
                                        : lastSupplierPrice !== undefined 
                                        ? 'bg-red-600 text-white hover:bg-red-700' 
                                        : 'bg-slate-800 text-white hover:bg-slate-900'
                                }`}
                                title={hasBasePriceDiff 
                                    ? `${isBasePriceCheaper ? 'Rẻ hơn chuẩn (-' : 'Mắc hơn chuẩn (+'}${formatNumber(basePriceDiff)}đ) - Bấm để lưu ${formatNumber(inputImportPrice)}đ làm giá chuẩn SP`
                                    : "Lưu thành giá vốn gốc của sản phẩm"
                                }
                            >
                                {isSaving ? <Loader size={11} className="animate-spin"/> : <Save size={11}/>}
                            </button>
                        )}
                        <button 
                            onClick={() => onCompare?.(product)}
                            className="p-1.5 bg-orange-50 text-orange-600 rounded-lg hover:bg-orange-600 hover:text-white transition shadow-2xs border border-orange-200 flex items-center justify-center h-6 w-6"
                            title="So sánh giá nhập"
                        >
                            <TrendingUp size={11}/>
                        </button>
                        <button 
                            onClick={() => onTrace?.(product)}
                            className="p-1.5 bg-purple-50 text-purple-600 rounded-lg hover:bg-purple-600 hover:text-white transition shadow-2xs border border-purple-200 flex items-center justify-center h-6 w-6"
                            title="Truy vết tồn kho"
                        >
                            <History size={11}/>
                        </button>
                    </div>
                )}
            </div>

            {/* Hàng 1: Huy hiệu tình trạng tồn kho */}
            <div className="my-1">
                <StockStatusBadge stock={totalStock} className="text-[10px]" />
            </div>

            {/* Hàng 2: Chi tiết số lượng từng kho */}
            <div className="grid grid-cols-3 gap-1 text-[9px] font-bold mb-1.5 bg-slate-50/80 p-1 rounded-lg border border-slate-100 text-center">
                {topWarehouses.map(w => {
                    const wStock = productInventory[w.id] || 0;
                    const colorClass = wStock > 5 ? 'text-emerald-600 font-bold' : wStock > 0 ? 'text-amber-600 font-bold' : 'text-slate-400 font-medium';
                    return (
                        <div key={w.id} className="min-w-0" title={`${w.name}: ${wStock}`}>
                            <div className="text-[8px] text-slate-400 uppercase truncate">{w.name}</div>
                            <div className={colorClass}>{wStock}</div>
                        </div>
                    );
                })}
            </div>

            {/* Hàng 3: Cảnh báo giá lệch chuẩn hoặc giá cao trực quan */}
            {hasBasePriceDiff ? (
                <div 
                    className={`flex items-center justify-between px-2 py-1 rounded-lg border-2 text-[10px] font-black mb-1.5 animate-fade-in shadow-2xs ${
                        isBasePriceCheaper
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950 ring-1 ring-emerald-200'
                            : 'bg-rose-50 border-rose-400 text-rose-950 ring-1 ring-rose-200'
                    }`} 
                    title={`Giá chuẩn SP hiện tại: ${formatNumber(product.importPrice)} đ. Đơn này nhập ${isBasePriceCheaper ? 'rẻ hơn' : 'mắc hơn'} ${formatNumber(basePriceDiff)} đ`}
                >
                    <span className="flex items-center gap-1">
                        {isBasePriceCheaper ? <TrendingDown size={12} className="text-emerald-600 shrink-0" /> : <TrendingUp size={12} className="text-rose-600 shrink-0" />}
                        <span>{isBasePriceCheaper ? '📉 Rẻ hơn chuẩn: -' : '📈 Mắc hơn chuẩn: +'}{formatNumber(basePriceDiff)} đ ({isBasePriceCheaper ? '-' : '+'}{basePriceDiffPercent.toFixed(1)}%)</span>
                    </span>
                    <span className={`text-[8px] px-1.5 py-0.5 rounded font-black uppercase shrink-0 ${
                        isBasePriceCheaper
                            ? 'bg-emerald-200 text-emerald-950 border border-emerald-300'
                            : 'bg-rose-200 text-rose-950 border border-rose-300'
                    }`}>
                        Chuẩn: {formatNumber(product.importPrice)}đ
                    </span>
                </div>
            ) : hasPriceIncreaseFromLast ? (
                <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 text-[10px] font-black mb-1.5 animate-fade-in" title={`Lần trước nhập ${formatNumber(lastSupplierPrice)} đ`}>
                    <span className="flex items-center gap-1">
                        <TrendingUp size={11} className="text-rose-600 shrink-0" />
                        <span>Tăng +{formatNumber(priceIncreaseDiff)} đ (+{priceIncreasePercent.toFixed(1)}%)</span>
                    </span>
                    <span className="text-[8px] text-rose-500 font-bold uppercase">vs lần trước</span>
                </div>
            ) : otherCheapestSupplier ? (
                <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-sky-50 border border-sky-300 text-sky-950 text-[10px] font-black mb-1.5 animate-fade-in shadow-2xs" title={`NCC ${otherCheapestSupplier.supplierName} từng bán ${formatNumber(otherCheapestSupplier.price)} đ (rẻ hơn ${formatNumber(otherCheapestSupplier.difference)} đ)`}>
                    <span className="flex items-center gap-1 truncate text-sky-900">
                        <Tag size={11} className="text-sky-600 shrink-0" />
                        <span className="truncate">NCC {otherCheapestSupplier.supplierName} rẻ hơn:</span>
                    </span>
                    <span className="text-emerald-700 font-black shrink-0 ml-1 bg-white px-1.5 py-0.5 rounded border border-sky-200 shadow-2xs">{formatNumber(otherCheapestSupplier.price)} đ</span>
                </div>
            ) : lastSupplierPrice !== undefined ? (
                <div className="flex items-center justify-between px-2 py-0.5 rounded bg-slate-50 text-slate-500 text-[9px] font-bold mb-1.5">
                    <span>Lần trước NCC này:</span>
                    <span className="text-slate-700 font-black">{formatNumber(lastSupplierPrice)} đ</span>
                </div>
            ) : isBasePriceHigher ? (
                <div className="flex items-center justify-between px-2 py-0.5 rounded bg-orange-50 text-orange-700 text-[9px] font-bold mb-1.5">
                    <span>Giá vốn gốc:</span>
                    <span className="text-orange-900 font-black">{formatNumber(product.importPrice)} đ</span>
                </div>
            ) : null}

            {/* Ô nhập giá vốn */}
            <div className="space-y-1 mb-2">
                <div className="flex items-center gap-1">
                    <div className="relative flex-1">
                        <NumericInput 
                            value={inputImportPrice}
                            onChange={setInputImportPrice}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    onAdd(product, inputQty, inputImportPrice, false);
                                    setInputQty(1);
                                }
                            }}
                            className={`w-full pl-7 pr-2 py-1.5 text-sm border rounded-lg font-bold text-right focus:ring-2 focus:ring-primary/20 outline-none shadow-2xs transition-colors ${
                                hasBasePriceDiff
                                    ? (isBasePriceCheaper
                                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950 ring-1 ring-emerald-200'
                                        : 'bg-rose-50 border-rose-400 text-rose-950 ring-1 ring-rose-200')
                                    : hasPriceIncreaseFromLast
                                    ? 'bg-rose-50 border-rose-400 text-rose-950 ring-1 ring-rose-200'
                                    : lastSupplierPrice !== undefined
                                    ? 'bg-amber-50/60 border-amber-300 text-slate-900'
                                    : 'bg-slate-900 border-slate-700 text-white'
                            }`}
                        />
                        <span className={`absolute left-2 top-1/2 -translate-y-1/2 text-[9px] font-bold flex items-center gap-0.5 ${
                            hasBasePriceDiff
                                ? (isBasePriceCheaper ? 'text-emerald-700' : 'text-rose-700')
                                : hasPriceIncreaseFromLast ? 'text-rose-700' : lastSupplierPrice !== undefined ? 'text-amber-700' : 'text-slate-400'
                        }`}>
                            {hasBasePriceDiff ? (
                                isBasePriceCheaper ? <TrendingDown size={10} className="text-emerald-600" /> : <AlertTriangle size={10} className="text-rose-600" />
                            ) : hasPriceIncreaseFromLast ? <AlertTriangle size={10} className="text-rose-600" /> : null}
                            VỐN
                        </span>
                    </div>
                </div>
            </div>

            {/* Nút nhập hàng */}
            <div className="flex space-x-1.5">
                <input 
                    type="number" 
                    value={inputQty} 
                    onChange={(e) => setInputQty(parseInt(e.target.value) || 0)} 
                    onFocus={(e) => e.target.select()} 
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            onAdd(product, inputQty, inputImportPrice, false);
                            setInputQty(1);
                        }
                    }}
                    className="w-12 px-1 py-1.5 text-xs border border-slate-200 bg-slate-50 text-slate-900 rounded-lg outline-none text-center font-bold focus:border-primary focus:bg-white transition" 
                    min="1" 
                />
                <button 
                    onClick={() => { onAdd(product, inputQty, inputImportPrice, false); setInputQty(1); }} 
                    className={`flex-1 py-1.5 text-white text-[11px] font-bold rounded-lg shadow-sm transition active:scale-95 flex items-center justify-center uppercase tracking-tight gap-1 ${
                        hasBasePriceDiff || hasPriceIncreaseFromLast 
                            ? 'bg-rose-600 hover:bg-rose-700' 
                            : otherCheapestSupplier 
                            ? 'bg-sky-600 hover:bg-sky-700' 
                            : 'bg-primary hover:bg-primary-hover'
                    }`}
                    title={isHighPrice ? "Giá đang lệch so với chuẩn hoặc lịch sử - Bấm để thêm và cân nhắc cập nhật" : "Thêm vào phiếu nhập"}
                >
                    {hasBasePriceDiff || hasPriceIncreaseFromLast ? <AlertTriangle size={12} className="text-rose-200" /> : otherCheapestSupplier ? <Tag size={12} className="text-sky-200" /> : <Plus size={13}/>} 
                    Nhập
                </button>
                <button 
                    onClick={() => { onAdd(product, inputQty, inputImportPrice, true); setInputQty(1); }} 
                    className="px-2.5 py-1.5 bg-slate-800 text-white text-[11px] font-bold rounded-lg shadow-sm flex items-center justify-center hover:bg-slate-900 transition active:scale-95" 
                    title="Nhập tiếp mặt hàng này (không xóa ô tìm kiếm)"
                >
                    <Plus size={13}/>
                </button>
            </div>
        </div>
    );
};

const CreateGoodsReceipt: React.FC<{ userRole: 'admin' | 'staff' | null, user: User | null, isCompactPane?: boolean }> = ({ userRole, user, isCompactPane = false }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [manufacturers, setManufacturers] = useState<any[]>([]);
  const [detailedInventory, setDetailedInventory] = useState<Record<string, Record<string, number>>>({});
  const [receipt, setReceipt] = useState<ReceiptItem[]>([]);
  const [todayReceipts, setTodayReceipts] = useState<GoodsReceipt[]>([]);
  
  // Nguồn dữ liệu nhập thêm
  const [plannedOrders, setPlannedOrders] = useState<PlannedOrder[]>([]);
  const [chinaImports, setChinaImports] = useState<ChinaImport[]>([]);
  const [sourceOrderDetails, setSourceOrderDetails] = useState<{type: 'planned'|'china', id: string} | null>(null);

  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'debt'>('paid');
  const [wasLastReceiptDebt, setWasLastReceiptDebt] = useState(false);
  const [receiptDebtReason, setReceiptDebtReason] = useState<'latest' | 'habitual' | 'active_debt' | null>(null);
  const lastLoadedSupplierIdRef = useRef<string | null>(null);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [isCreatingNewBank, setIsCreatingNewBank] = useState(false);
  const [newBankDetails, setNewBankDetails] = useState({ bankName: '', accountNumber: '', accountName: '' });
  const [hasInvoice, setHasInvoice] = useState(false);
  const [receiptDate, setReceiptDate] = useState(getTodayString());
  const [receiptImages, setReceiptImages] = useState<string[]>([]);
  const [viewingImageReceiptId, setViewingImageReceiptId] = useState<string | null>(null);
  const [viewingImageInitialIdx, setViewingImageInitialIdx] = useState<number>(0);
  const [supplierPriceHistory, setSupplierPriceHistory] = useState<Record<string, number>>({});
  const [supplierSearchTerm, setSupplierSearchTerm] = useState('');
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);
  const supplierDropdownRef = useRef<HTMLDivElement>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = isFullscreen ? 32 : 12;
  const [toast, setToast] = useState<{ message: string; type: 'error' | 'success'; duration?: number } | null>(null);

  // Modal states
  const [selectedReceiptDetail, setSelectedReceiptDetail] = useState<GoodsReceipt | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedReceiptEdit, setSelectedReceiptEdit] = useState<GoodsReceipt | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [isPriceComparisonOpen, setIsPriceComparisonOpen] = useState(false);
  const [selectedPriceComparisonProduct, setSelectedPriceComparisonProduct] = useState<Product | null>(null);
  const [isLedgerModalOpen, setIsLedgerModalOpen] = useState(false);
  const [selectedLedgerProductId, setSelectedLedgerProductId] = useState<string | null>(null);
  const [recentAllReceipts, setRecentAllReceipts] = useState<GoodsReceipt[]>([]);
  const [highPriceWarningData, setHighPriceWarningData] = useState<HighPriceWarningData | null>(null);
  const [isHighPriceModalOpen, setIsHighPriceModalOpen] = useState(false);
  const [acknowledgedHighPriceIds, setAcknowledgedHighPriceIds] = useState<Set<string>>(new Set());
  const [priceDiffItems, setPriceDiffItems] = useState<PriceDiffItem[]>([]);
  const [isPriceDiffModalOpen, setIsPriceDiffModalOpen] = useState(false);
  const isAdmin = userRole === 'admin';
  const [todayReceiptsSearchTerm, setTodayReceiptsSearchTerm] = useState('');

  const summaryTodayReceipts = useMemo(() => {
    const count = todayReceipts.length;
    const total = todayReceipts.reduce((sum, r) => sum + (r.total || r.finalAmount || 0), 0);
    const debt = todayReceipts.filter(r => r.paymentStatus === 'debt').reduce((sum, r) => sum + (r.total || r.finalAmount || 0), 0);
    return { count, total, debt };
  }, [todayReceipts]);

  const filteredTodayReceipts = useMemo(() => {
    if (!todayReceiptsSearchTerm.trim()) return todayReceipts;
    return todayReceipts.filter(receipt => {
      return (
        (receipt.supplierName && searchVietnameseMatch(receipt.supplierName, todayReceiptsSearchTerm)) ||
        (receipt.warehouseName && searchVietnameseMatch(receipt.warehouseName, todayReceiptsSearchTerm)) ||
        (receipt.creatorName && searchVietnameseMatch(receipt.creatorName, todayReceiptsSearchTerm)) ||
        (receipt.paymentMethodName && searchVietnameseMatch(receipt.paymentMethodName, todayReceiptsSearchTerm)) ||
        (receipt.notes && searchVietnameseMatch(receipt.notes, todayReceiptsSearchTerm)) ||
        (receipt.items && receipt.items.some(item => item.productName && searchVietnameseMatch(item.productName, todayReceiptsSearchTerm)))
      );
    });
  }, [todayReceipts, todayReceiptsSearchTerm]);

  useEffect(() => {
    onSnapshot(query(collection(db, "products"), orderBy("name")), (snap) => setProducts(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product))));
    onSnapshot(query(collection(db, "suppliers"), orderBy("name")), (snap) => setSuppliers(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Supplier))));
    onSnapshot(query(collection(db, "warehouses"), orderBy("name")), (snap) => setWarehouses(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Warehouse))));
    onSnapshot(query(collection(db, "paymentMethods"), orderBy("name")), (snap) => setPaymentMethods(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as PaymentMethod))));
    onSnapshot(query(collection(db, "manufacturers"), orderBy("name")), (snap) => setManufacturers(snap.docs.map(doc => ({ id: doc.id, ...doc.data() }))));
    
    // Inventory listener
    onSnapshot(query(collectionGroup(db, 'inventory')), (snapshot) => { 
        const data: Record<string, Record<string, number>> = {}; 
        snapshot.forEach(doc => { 
            const d = doc.data() as { warehouseId?: string; stock: number }; 
            const pid = doc.ref.parent.parent?.id; 
            const warehouseId = d.warehouseId || doc.id;
            if (pid && warehouseId) { 
                if (!data[pid]) data[pid] = {}; 
                data[pid][warehouseId] = d.stock || 0; 
            } 
        }); 
        setDetailedInventory(data); 
    });

    // Tải các đơn nguồn
    onSnapshot(query(collection(db, "plannedOrders"), where("status", "==", "pending")), (snap) => setPlannedOrders(snap.docs.map(d => ({id: d.id, ...d.data()} as PlannedOrder))));
    
    // CẬP NHẬT: Lấy các đơn hàng Trung Quốc ở trạng thái đã thanh toán hoặc đang nhập hàng (để có thể nhập)
    onSnapshot(query(collection(db, "chinaImports"), where("status", "in", ["paid", "importing"])), (snap) => setChinaImports(snap.docs.map(d => ({id: d.id, ...d.data()} as ChinaImport))));

    const startOfToday = new Date(); startOfToday.setHours(0,0,0,0);
    onSnapshot(query(collection(db, "goodsReceipts"), where("createdAt", ">=", Timestamp.fromDate(startOfToday)), orderBy("createdAt", "desc")), (snap) => setTodayReceipts(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as GoodsReceipt))));

    // Tải 200 đơn nhập gần nhất để tổng hợp mặt bằng giá thị trường và phát hiện giá rẻ hơn
    onSnapshot(query(collection(db, "goodsReceipts"), orderBy("createdAt", "desc"), limit(200)), (snap) => {
        setRecentAllReceipts(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as GoodsReceipt)));
    });

    setLoading(false);
  }, []);

  // Reset các xác nhận giá cao khi đổi NCC
  useEffect(() => {
      setAcknowledgedHighPriceIds(new Set());
  }, [selectedSupplierId]);

  // Tổng hợp giá rẻ nhất theo từng sản phẩm từ các NCC
  const marketPriceMap = useMemo(() => {
      const map: Record<string, {
          minPrice: number;
          cheapestSupplierName: string;
          cheapestSupplierId: string;
          cheapestDate?: Date;
          suppliers: {
              supplierId: string;
              supplierName: string;
              lastPrice: number;
              minPrice: number;
              lastDate?: Date;
          }[];
      }> = {};

      const supplierNameLookup = new Map<string, string>();
      suppliers.forEach(s => supplierNameLookup.set(s.id, s.name));

      recentAllReceipts.forEach(receipt => {
          const sId = receipt.supplierId;
          const sName = receipt.supplierName || supplierNameLookup.get(sId) || 'NCC khác';
          const rDate = receipt.createdAt?.toDate?.() || undefined;

          (receipt.items || []).forEach(item => {
              if (!item.productId || !item.importPrice || item.importPrice <= 0) return;
              if (!map[item.productId]) {
                  map[item.productId] = {
                      minPrice: item.importPrice,
                      cheapestSupplierName: sName,
                      cheapestSupplierId: sId,
                      cheapestDate: rDate,
                      suppliers: []
                  };
              }

              const entry = map[item.productId];
              let sRecord = entry.suppliers.find(s => s.supplierId === sId);
              if (!sRecord) {
                  sRecord = {
                      supplierId: sId,
                      supplierName: sName,
                      lastPrice: item.importPrice,
                      minPrice: item.importPrice,
                      lastDate: rDate
                  };
                  entry.suppliers.push(sRecord);
              } else {
                  if (item.importPrice < sRecord.minPrice) {
                      sRecord.minPrice = item.importPrice;
                  }
                  if (!sRecord.lastDate || (rDate && rDate > sRecord.lastDate)) {
                      sRecord.lastDate = rDate;
                      sRecord.lastPrice = item.importPrice;
                  }
              }

              if (item.importPrice < entry.minPrice) {
                  entry.minPrice = item.importPrice;
                  entry.cheapestSupplierName = sName;
                  entry.cheapestSupplierId = sId;
                  entry.cheapestDate = rDate;
              }
          });
      });

      return map;
  }, [recentAllReceipts, suppliers]);

  useEffect(() => {
      if (!selectedSupplierId) { 
          setSupplierPriceHistory({}); 
          setWasLastReceiptDebt(false);
          setReceiptDebtReason(null);
          lastLoadedSupplierIdRef.current = null;
          return; 
      }

      const processSupplierReceipts = (docs: any[]) => {
          // Gộp đơn từ todayReceipts và snapshot để luôn có dữ liệu mới nhất hôm nay
          const receiptsMap = new Map<string, any>();
          todayReceipts.forEach(r => {
              if (r.supplierId === selectedSupplierId) {
                  receiptsMap.set(r.id, r);
              }
          });
          docs.forEach(doc => {
              const data = typeof doc.data === 'function' ? doc.data() : doc;
              const id = doc.id || data.id;
              receiptsMap.set(id, { id, ...data });
          });

          const allSupplierReceipts = Array.from(receiptsMap.values()).sort((a, b) => {
              const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
              const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
              return tB - tA;
          });

          const historyMap: Record<string, number> = {};
          [...allSupplierReceipts].reverse().forEach(data => {
              if (data.items) data.items.forEach((item: any) => { historyMap[item.productId] = item.importPrice; });
          });
          setSupplierPriceHistory(historyMap);

          if (allSupplierReceipts.length > 0) {
              const latestReceiptDoc = allSupplierReceipts[0];
              const isLatestDebt = isReceiptOriginallyOrCurrentlyDebt(latestReceiptDoc);

              const hasActiveUnpaidDebt = allSupplierReceipts.some(r => {
                  const tot = Number(r.total ?? r.finalAmount ?? r.totalAmount ?? 0);
                  const pd = Number(r.amountPaid ?? 0);
                  return r.paymentStatus === 'debt' || r.status === 'debt' || (tot > 0 && pd < tot);
              });

              const totalCount = allSupplierReceipts.length;
              const debtCount = allSupplierReceipts.filter(r => isReceiptOriginallyOrCurrentlyDebt(r)).length;
              const isHabitualDebt = totalCount > 0 && (
                  hasActiveUnpaidDebt ||
                  (totalCount <= 2 && debtCount >= 1) ||
                  (debtCount / totalCount >= 0.3)
              );

              const shouldDefaultDebt = isLatestDebt || hasActiveUnpaidDebt || isHabitualDebt;

              let reason: 'active_debt' | 'latest' | 'habitual' | null = null;
              if (hasActiveUnpaidDebt) {
                  reason = 'active_debt';
              } else if (isLatestDebt) {
                  reason = 'latest';
              } else if (isHabitualDebt) {
                  reason = 'habitual';
              }
              setReceiptDebtReason(reason);
              setWasLastReceiptDebt(shouldDefaultDebt);

              if (lastLoadedSupplierIdRef.current !== selectedSupplierId) {
                  if (shouldDefaultDebt) {
                      setPaymentStatus('debt');
                      setSelectedPaymentMethodId('');
                  } else {
                      setPaymentStatus('paid');
                      if (latestReceiptDoc.paymentMethodId) {
                          setSelectedPaymentMethodId(latestReceiptDoc.paymentMethodId);
                      }
                  }
                  lastLoadedSupplierIdRef.current = selectedSupplierId;
              }
          } else {
              setWasLastReceiptDebt(false);
              setReceiptDebtReason(null);
              if (lastLoadedSupplierIdRef.current !== selectedSupplierId) {
                  setPaymentStatus('paid');
                  lastLoadedSupplierIdRef.current = selectedSupplierId;
              }
          }
      };

      return onSnapshot(query(collection(db, "goodsReceipts"), where("supplierId", "==", selectedSupplierId), orderBy("createdAt", "desc"), limit(50)), (snapshot) => {
          processSupplierReceipts(snapshot.docs);
      }, (err) => {
          console.warn("Lỗi tải lịch sử đơn nhập của NCC:", err);
          processSupplierReceipts([]);
      });
  }, [selectedSupplierId, todayReceipts]);

  const addToReceipt = (product: Product, quantity: number, importPrice: number, keepSearch: boolean = false) => {
    if (quantity <= 0) return;
    setReceipt(prev => {
      const existing = prev.find(item => item.productId === product.id);
      if (existing) {
        return prev.map(item => item.productId === product.id ? { ...item, quantity: item.quantity + quantity, importPrice } : item);
      } else {
        return [...prev, { productId: product.id, productName: product.name, quantity, importPrice, originalImportPrice: product.importPrice, updateImportPrice: false, isCombo: !!product.isCombo, comboItems: product.comboItems || [] }];
      }
    });
    if (!keepSearch) {
      setSearchTerm('');
    }
    setToast({ 
      message: `Đã thêm ${product.name} (SL: ${formatNumber(quantity)}) thành công!`, 
      type: 'success',
      duration: 1000 
    });
  };

  const handleRequestAdd = (product: Product, quantity: number, importPrice: number, keepSearch: boolean = false) => {
      if (quantity <= 0) return;

      const lastPrice = supplierPriceHistory[product.id];
      const marketInfo = marketPriceMap[product.id];
      const currentSupplier = suppliers.find(s => s.id === selectedSupplierId);

      // 1. Kiểm tra nếu giá nhập cao hơn lần nhập trước của chính NCC này
      const isHigherThanLast = lastPrice !== undefined && lastPrice > 0 && importPrice > lastPrice;
      const priceIncreaseFromLast = isHigherThanLast && lastPrice ? {
          amount: importPrice - lastPrice,
          percent: ((importPrice - lastPrice) / lastPrice) * 100
      } : undefined;

      // 2. Kiểm tra nếu có NCC khác từng bán rẻ hơn giá đang nhập
      let cheapestOther: { supplierName: string; price: number; difference: number; date?: Date } | undefined = undefined;
      if (marketInfo && marketInfo.suppliers && marketInfo.suppliers.length > 0) {
          const candidates = marketInfo.suppliers.filter(s => s.supplierId !== selectedSupplierId && s.minPrice < importPrice);
          if (candidates.length > 0) {
              candidates.sort((a, b) => a.minPrice - b.minPrice);
              const best = candidates[0];
              cheapestOther = {
                  supplierName: best.supplierName,
                  price: best.minPrice,
                  difference: importPrice - best.minPrice,
                  date: best.lastDate
              };
          }
      }

      // 3. Kiểm tra nếu giá nhập khác biệt (cao hơn HOẶC rẻ hơn) so với giá vốn gốc thiết lập
      const isDiffFromBase = product.importPrice > 0 && importPrice !== product.importPrice;
      const basePriceDifference = isDiffFromBase ? (importPrice - product.importPrice) : undefined;

      const hasWarning = isHigherThanLast || !!cheapestOther || isDiffFromBase;
      const ackKey = `${product.id}_${importPrice}`;

      // Nếu có cảnh báo giá cao và chưa được xác nhận trong phiên này
      if (hasWarning && !acknowledgedHighPriceIds.has(ackKey)) {
          setHighPriceWarningData({
              product,
              supplierName: currentSupplier?.name || 'Nhà cung cấp đã chọn',
              inputPrice: importPrice,
              quantity,
              lastSupplierPrice: lastPrice,
              cheapestOtherSupplier: cheapestOther,
              basePriceDifference,
              priceIncreaseFromLast,
              keepSearch
          });
          setIsHighPriceModalOpen(true);
          return;
      }

      // Thêm bình thường nếu không có cảnh báo hoặc đã được xác nhận
      addToReceipt(product, quantity, importPrice, keepSearch);
  };

  const handleConfirmHighPriceAdd = (customPrice?: number, customQty?: number) => {
      if (!highPriceWarningData) return;
      const targetProduct = highPriceWarningData.product;
      const finalPrice = typeof customPrice === 'number' && customPrice >= 0 ? customPrice : (highPriceWarningData.inputPrice || 0);
      const finalQty = typeof customQty === 'number' && customQty > 0 ? customQty : (highPriceWarningData.quantity || 1);
      const keepSearch = !!highPriceWarningData.keepSearch;
      
      const ackKey = `${targetProduct.id}_${finalPrice}`;
      setAcknowledgedHighPriceIds(prev => new Set(prev).add(ackKey));
      
      setIsHighPriceModalOpen(false);
      setHighPriceWarningData(null);
      
      addToReceipt(targetProduct, finalQty, finalPrice, keepSearch);
  };

  const handleAdjustPrice = () => {
      if (!highPriceWarningData) return;
      // Đóng modal để người dùng điều chỉnh lại ô nhập nếu muốn
      setIsHighPriceModalOpen(false);
      setHighPriceWarningData(null);
  };

  const handleOpenComparisonFromWarning = (product: Product) => {
      setSelectedPriceComparisonProduct(product);
      setIsPriceComparisonOpen(true);
  };

  const moveItemUp = (index: number) => {
    if (index <= 0) return;
    setReceipt(prev => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index - 1];
      next[index - 1] = temp;
      return next;
    });
  };

  const moveItemDown = (index: number) => {
    if (index >= receipt.length - 1) return;
    setReceipt(prev => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index + 1];
      next[index + 1] = temp;
      return next;
    });
  };

  const handleImportFromSource = (val: string) => {
      if (!val) return;
      const [type, id] = val.split(':');
      
      if (type === 'planned') {
          const order = plannedOrders.find(o => o.id === id);
          if (order) {
              setSelectedSupplierId(order.supplierId);
              setSupplierSearchTerm(order.supplierName);
              const items: ReceiptItem[] = order.items.map(i => {
                  const p = products.find(prod => prod.id === i.productId);
                  return {
                      productId: i.productId,
                      productName: i.productName,
                      quantity: i.quantity,
                      importPrice: p?.importPrice || 0,
                      originalImportPrice: p?.importPrice || 0,
                      updateImportPrice: false,
                      isCombo: p?.isCombo || false,
                      comboItems: p?.comboItems || []
                  };
              });
              setReceipt(items);
              setSourceOrderDetails({ type: 'planned', id });
              setToast({ message: `Đã tải ${items.length} SP từ đơn dự kiến`, type: 'success' });
          }
      } else if (type === 'china') {
          const imp = chinaImports.find(o => o.id === id);
          if (imp) {
              const tqSupplier = suppliers.find(s => s.name.toLowerCase().includes('trung quốc'));
              if (tqSupplier) {
                  setSelectedSupplierId(tqSupplier.id);
                  setSupplierSearchTerm(tqSupplier.name);
              } else {
                  setSelectedSupplierId('');
                  setSupplierSearchTerm('Trung Quốc');
              }

              const cashPayment = paymentMethods.find(p => p.name.toLowerCase().includes('tiền mặt'));
              if (cashPayment) {
                  setSelectedPaymentMethodId(cashPayment.id);
                  setPaymentStatus('paid');
              } else {
                  setSelectedPaymentMethodId('');
              }

              const externalWarehouse = warehouses.find(w => w.name.toLowerCase().includes('ngoài ch') || w.name.toLowerCase().includes('ngoài cửa hàng'));
              if (externalWarehouse) {
                  setSelectedWarehouseId(externalWarehouse.id);
              }

              const items: ReceiptItem[] = imp.items.map(i => {
                  const p = products.find(prod => prod.id === i.productId);
                  const basePriceVND = Math.round(i.priceCNY * imp.exchangeRate);
                  return {
                      productId: i.productId,
                      productName: i.productName,
                      quantity: i.quantity,
                      importPrice: basePriceVND,
                      originalImportPrice: p?.importPrice || 0,
                      updateImportPrice: false,
                      isCombo: p?.isCombo || false,
                      comboItems: p?.comboItems || []
                  };
              });
              setReceipt(items);
              setSourceOrderDetails({ type: 'china', id });
              setToast({ message: `Đã tải ${items.length} SP từ đơn TQ (Giá gốc)`, type: 'success' });
          }
      }
  };

  const handleUpdateProductImportPrice = async (productId: string, newPrice: number) => {
    try {
        await updateDoc(doc(db, 'products', productId), { importPrice: newPrice });
        setToast({ message: "Đã cập nhật giá vốn gốc sản phẩm!", type: 'success' });
    } catch (e) {
        console.error(e);
        setToast({ message: "Lỗi khi cập nhật giá vốn gốc.", type: 'error' });
    }
  };

  const handleSaveNewBank = async () => {
      if (!selectedSupplierId) {
          setToast({ message: "Vui lòng chọn nhà cung cấp trước.", type: 'error' });
          return;
      }
      if (!newBankDetails.bankName || !newBankDetails.accountNumber) {
          setToast({ message: "Vui lòng nhập tên ngân hàng và số tài khoản", type: 'error' });
          return;
      }
      try {
          const newId = Date.now().toString();
          const newAccount = { id: newId, ...newBankDetails };
          await updateDoc(doc(db, 'suppliers', selectedSupplierId), {
              bankAccounts: arrayUnion(newAccount)
          });
          setSelectedBankAccountId(newId);
          setIsCreatingNewBank(false);
          setNewBankDetails({ bankName: '', accountNumber: '', accountName: '' });
          setToast({ message: "Đã lưu tài khoản ngân hàng mới!", type: 'success' });
      } catch (e: any) {
          console.error(e);
          setToast({ message: "Lỗi khi lưu tài khoản NH: " + e.message, type: 'error' });
      }
  };

  const handleQuickCreateSupplier = async (data: any) => {
    try {
        const docRef = await addDoc(collection(db, 'suppliers'), { ...data, createdAt: serverTimestamp() });
        setSelectedSupplierId(docRef.id);
        setSupplierSearchTerm(data.name);
        setIsSupplierModalOpen(false);
        setToast({ message: "Đã tạo nhà cung cấp thành công!", type: 'success' });
    } catch (e) {
        console.error(e);
        setToast({ message: "Lỗi khi tạo nhà cung cấp.", type: 'error' });
    }
  };

  const handleInitiateConfirmReceipt = () => {
    if (receipt.length === 0 || !selectedSupplierId || !selectedWarehouseId) { 
        alert("Vui lòng chọn đầy đủ Nhà cung cấp, Kho nhập và ít nhất 1 sản phẩm."); 
        return; 
    }
    if (paymentStatus === 'paid' && !selectedPaymentMethodId) {
        alert("Vui lòng chọn Phương thức thanh toán khi thanh toán ngay, hoặc tích chọn 'Ghi nợ NCC' nếu chưa thanh toán.");
        return;
    }

    // Kiểm tra chênh lệch giữa giá nhập sau cùng của đơn này và giá chuẩn của sản phẩm
    const diffs: PriceDiffItem[] = [];
    for (const item of receipt) {
        const prod = products.find(p => p.id === item.productId);
        const standardPrice = prod ? prod.importPrice : item.originalImportPrice;
        if (standardPrice !== undefined && item.importPrice !== standardPrice) {
            const diff = item.importPrice - standardPrice;
            const percentDiff = standardPrice > 0 ? (diff / standardPrice) * 100 : 0;
            diffs.push({
                productId: item.productId,
                productName: item.productName || prod?.name || 'Sản phẩm',
                shortName: prod?.shortName,
                standardPrice,
                receiptPrice: item.importPrice,
                quantity: item.quantity,
                difference: diff,
                percentDiff
            });
        }
    }

    if (diffs.length > 0) {
        setPriceDiffItems(diffs);
        setIsPriceDiffModalOpen(true);
    } else {
        // Không có sản phẩm nào lệch giá so với giá chuẩn -> Nhập ngay
        executeConfirmReceipt(new Set());
    }
  };

  const executeConfirmReceipt = async (productsToUpdateStandardPrice: Set<string> = new Set()) => {
    setIsProcessing(true);
    try {
      await runTransaction(db, async (transaction) => {
          const selSup = suppliers.find(s => s.id === selectedSupplierId)!;
          const selWh = warehouses.find(w => w.id === selectedWarehouseId)!;
          const total = receipt.reduce((sum, item) => sum + item.importPrice * item.quantity, 0);
          
          const selectedDateObj = new Date(receiptDate);
          const now = new Date();
          selectedDateObj.setHours(now.getHours(), now.getMinutes(), now.getSeconds());
          const finalCreatedAt = Timestamp.fromDate(selectedDateObj);

          let currentBal = 0;
          let accountRef = null;

          let finalBankAccountId = null;
          let finalBankDetails = null;
          if (paymentStatus === 'paid') {
              const supplierRef = doc(db, 'suppliers', selSup.id);
              const supplierSnap = await transaction.get(supplierRef);
              if (supplierSnap.exists()) {
                  let supplierData = supplierSnap.data();
                  let accounts = supplierData.bankAccounts || [];
                  if (isCreatingNewBank && newBankDetails.bankName && newBankDetails.accountNumber) {
                      const newId = Date.now().toString();
                      const newAccount = {
                          id: newId,
                          bankName: newBankDetails.bankName,
                          accountNumber: newBankDetails.accountNumber,
                          accountName: newBankDetails.accountName
                      };
                      accounts.push(newAccount);
                      transaction.update(supplierRef, { bankAccounts: accounts });
                      finalBankAccountId = newId;
                      finalBankDetails = newAccount;
                  } else if (selectedBankAccountId) {
                      finalBankAccountId = selectedBankAccountId;
                      finalBankDetails = accounts.find((a: any) => a.id === selectedBankAccountId) || null;
                  }
              }
          }
          if (paymentStatus === 'paid' && selectedPaymentMethodId) {
              accountRef = doc(db, 'paymentMethods', selectedPaymentMethodId);
              const accSnap = await transaction.get(accountRef);
              if (accSnap.exists()) currentBal = (accSnap.data() as any).balance || 0;
          }

          const receiptRef = doc(collection(db, 'goodsReceipts'));
          transaction.set(receiptRef, { 
            items: receipt.map(({ productId, productName, quantity, importPrice, isCombo }) => ({ 
              productId: productId || '', 
              productName: productName || '', 
              quantity: quantity || 0, 
              importPrice: importPrice || 0, 
              isCombo: !!isCombo 
            })), 
            productIds: receipt.map(i => i.productId),
            total, 
            supplierId: selSup.id, 
            supplierName: selSup.name,
             supplierBankAccountId: finalBankAccountId,
             supplierBankDetails: finalBankDetails, 
            warehouseId: selWh.id, 
            warehouseName: selWh.name, 
            paymentMethodId: selectedPaymentMethodId || null, 
            paymentMethodName: paymentMethods.find(p => p.id === selectedPaymentMethodId)?.name || null, 
            paymentStatus, 
            wasOriginallyDebt: paymentStatus === 'debt',
            amountPaid: paymentStatus === 'paid' ? total : 0,
            paidAt: paymentStatus === 'paid' ? finalCreatedAt : null,
            hasInvoice, 
            receiptImages: receiptImages.length > 0 ? receiptImages : [],
            deliveryImages: receiptImages.length > 0 ? receiptImages : [],
            createdAt: finalCreatedAt, 
            creatorName: user?.displayName || user?.email || 'POS' 
          });

          if (paymentStatus === 'paid' && accountRef) {
              const finalBal = currentBal - total;
              transaction.update(accountRef, { balance: finalBal });
              transaction.set(doc(collection(db, 'paymentLogs')), { 
                paymentMethodId: selectedPaymentMethodId, 
                paymentMethodName: paymentMethods.find(p => p.id === selectedPaymentMethodId)?.name || 'N/A', 
                type: 'withdraw', 
                amount: total, 
                balanceAfter: finalBal, 
                note: `Nhập hàng từ ${selSup.name}`, 
                relatedId: receiptRef.id, 
                relatedType: 'receipt', 
                createdAt: finalCreatedAt, 
                creatorName: user?.displayName || user?.email || 'POS' 
              });
          }

          for (const item of receipt) {
            if (item.isCombo && item.comboItems) {
                for (const cItem of item.comboItems) {
                    const totalAdd = cItem.quantity * item.quantity;
                    const invRef = doc(db, 'products', cItem.productId, 'inventory', selectedWarehouseId);
                    transaction.set(invRef, { stock: increment(totalAdd), warehouseId: selWh.id, warehouseName: selWh.name }, { merge: true });
                    if (hasInvoice) transaction.update(doc(db, 'products', cItem.productId), { totalInvoicedStock: increment(totalAdd) });
                }
            } else {
                const invRef = doc(db, 'products', item.productId, 'inventory', selectedWarehouseId);
                transaction.set(invRef, { stock: increment(item.quantity), warehouseId: selWh.id, warehouseName: selWh.name }, { merge: true });
                if (hasInvoice) transaction.update(doc(db, 'products', item.productId), { totalInvoicedStock: increment(item.quantity) });
            }

            // Chỉ cập nhật giá chuẩn sản phẩm nếu người dùng đã đồng ý cập nhật cho SP này
            if (productsToUpdateStandardPrice.has(item.productId)) {
                transaction.update(doc(db, 'products', item.productId), { importPrice: item.importPrice });
            }
          }

          if (sourceOrderDetails) {
              if (sourceOrderDetails.type === 'planned') {
                  transaction.update(doc(db, 'plannedOrders', sourceOrderDetails.id), { status: 'completed' });
              } else if (sourceOrderDetails.type === 'china') {
                  transaction.update(doc(db, 'chinaImports', sourceOrderDetails.id), { status: 'imported' });
              }
          }
      });
      setIsPriceDiffModalOpen(false);
      setPriceDiffItems([]);
      setReceipt([]); setSelectedSupplierId(''); setSupplierSearchTerm(''); setSourceOrderDetails(null); setReceiptImages([]);
      setPaymentStatus('paid');
      setWasLastReceiptDebt(false);
      lastLoadedSupplierIdRef.current = null;

      const updateMsg = productsToUpdateStandardPrice.size > 0 
          ? ` (Đã cập nhật giá chuẩn cho ${productsToUpdateStandardPrice.size} SP)` 
          : priceDiffItems.length > 0 
          ? ' (Đã giữ nguyên giá chuẩn cũ)' 
          : '';
      setToast({ 
          message: `Nhập hàng thành công! (${paymentStatus === 'debt' ? 'Ghi nợ NCC' : 'Đã thanh toán'})${updateMsg}`, 
          type: 'success',
          duration: 3500
      });
    } catch (err: any) { 
        console.error(err); 
        setToast({ message: "Lỗi khi nhập hàng: " + err.message, type: 'error' });
    } finally { setIsProcessing(false); }
  };

  const handleQuickCreateProduct = async (data: any) => {
    try {
        const docRef = await addDoc(collection(db, 'products'), { ...data, createdAt: serverTimestamp() });
        const newProduct = { id: docRef.id, ...data } as Product;
        addToReceipt(newProduct, 1, newProduct.importPrice);
        setIsProductModalOpen(false);
        setToast({ message: `Đã tạo ${newProduct.name} và thêm vào phiếu (SL: 1) thành công!`, type: 'success', duration: 1000 });
    } catch (e) {
        console.error(e);
        setToast({ message: "Lỗi khi tạo sản phẩm.", type: 'error' });
    }
  };

  const filteredProducts = useMemo(() => {
    const lower = searchTerm.toLowerCase();
    return products.filter(p => (p.name || '').toLowerCase().includes(lower) || (p.shortName || '').toLowerCase().includes(lower));
  }, [products, searchTerm]);
  const maxPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  useEffect(() => {
    if (currentPage > maxPages) {
      setCurrentPage(1);
    }
  }, [currentPage, maxPages]);
  const paginatedProducts = useMemo(() => filteredProducts.slice((currentPage - 1) * pageSize, currentPage * pageSize), [filteredProducts, currentPage, pageSize]);

  const suggestedProducts = useMemo(() => {
      if (!selectedSupplierId) return [];
      const supplierProducts = products.filter(p => p.id in supplierPriceHistory);
      return supplierProducts.sort((a, b) => {
          const invA = Object.values(detailedInventory[a.id] || {}).reduce((s, v) => s + v, 0);
          const invB = Object.values(detailedInventory[b.id] || {}).reduce((s, v) => s + v, 0);
          return invA - invB;
      }).slice(0, 10);
  }, [selectedSupplierId, products, supplierPriceHistory, detailedInventory]);

  return (
    <div className={`flex flex-col h-full gap-4 ${isFullscreen ? 'fixed inset-0 bg-slate-100 z-[100] p-4 overflow-y-auto' : ''}`}>
        {toast && <Toast message={toast.message} type={toast.type} duration={toast.duration} onClose={() => setToast(null)} />}
        
        {(() => {
            const viewingReceipt = viewingImageReceiptId ? todayReceipts.find(r => r.id === viewingImageReceiptId) : null;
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
        <GoodsReceiptDetailModal receipt={todayReceipts.find(r => r.id === selectedReceiptDetail?.id) || selectedReceiptDetail} isOpen={isDetailModalOpen} onClose={() => setIsDetailModalOpen(false)} userRole={userRole} />
        <GoodsReceiptEditModal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} receipt={todayReceipts.find(r => r.id === selectedReceiptEdit?.id) || selectedReceiptEdit} suppliers={suppliers} paymentMethods={paymentMethods} warehouses={warehouses} products={products} />
        {isProductModalOpen && <ProductModal product={null} manufacturers={manufacturers} allProductsForCombo={products} onClose={() => setIsProductModalOpen(false)} onSave={handleQuickCreateProduct} existingNames={products.map(p => p.name)} />}
        {isSupplierModalOpen && <SupplierModal supplier={null} onClose={() => setIsSupplierModalOpen(false)} onSave={handleQuickCreateSupplier} existingNames={suppliers.map(s => s.name)} />}
        <HighPriceWarningModal 
            isOpen={isHighPriceModalOpen}
            onClose={() => { setIsHighPriceModalOpen(false); setHighPriceWarningData(null); }}
            data={highPriceWarningData}
            onConfirmAdd={handleConfirmHighPriceAdd}
            onAdjustPrice={handleAdjustPrice}
            onOpenPriceComparison={handleOpenComparisonFromWarning}
        />
        <StandardPriceDiffModal
            isOpen={isPriceDiffModalOpen}
            onClose={() => setIsPriceDiffModalOpen(false)}
            diffItems={priceDiffItems}
            onConfirmWithUpdates={async (selectedIds) => {
                await executeConfirmReceipt(new Set(selectedIds));
            }}
            onConfirmKeepOldPrices={async () => {
                await executeConfirmReceipt(new Set());
            }}
            isProcessing={isProcessing}
        />
        
        <div className={`flex flex-col ${isFullscreen || !isCompactPane ? 'lg:flex-row' : ''} gap-4 flex-1 ${isFullscreen ? 'min-h-0' : ''}`}>
            <div className={`flex flex-col min-h-0 ${isFullscreen ? 'lg:w-[65%]' : isCompactPane ? 'w-full' : 'lg:w-3/5'}`}>
                <div className="bg-white p-4 rounded-2xl shadow-md flex-1 flex flex-col border-2 border-slate-200 overflow-hidden">
                    <div className="flex-1 overflow-y-auto pr-1 space-y-4">
                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-sm font-black uppercase text-blue-600">Nghiệp vụ nhập</h3>
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                                    <div className="flex items-center bg-white border border-slate-300 rounded-lg px-2 py-1 shadow-sm">
                                        <Calendar size={14} className="text-slate-400 mr-2" />
                                        <input 
                                            type="date" 
                                            value={receiptDate} 
                                            onChange={e => setReceiptDate(e.target.value)} 
                                            className="text-xs font-black uppercase text-slate-800 outline-none border-none p-0 focus:ring-0" 
                                            style={{ colorScheme: 'light' }}
                                        />
                                    </div>
                                    <label className="flex items-center space-x-2 cursor-pointer"><input type="checkbox" checked={hasInvoice} onChange={e => setHasInvoice(e.target.checked)} className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-0" /><span className="text-xs font-black uppercase text-blue-600">Có HĐ Đỏ</span></label>
                                    <label 
                                        className={`flex items-center space-x-1.5 cursor-pointer px-2 py-1 rounded-lg transition-all ${
                                            paymentStatus === 'debt' 
                                                ? 'bg-red-50 border border-red-300 ring-2 ring-red-100 shadow-xs' 
                                                : 'hover:bg-slate-100'
                                        }`}
                                        title={wasLastReceiptDebt ? "Đã tự động chọn Ghi nợ vì đơn nhập gần nhất của NCC này là nợ" : "Đánh dấu nhập hàng ghi nợ NCC"}
                                    >
                                        <input 
                                            type="checkbox" 
                                            checked={paymentStatus === 'debt'} 
                                            onChange={e => setPaymentStatus(e.target.checked ? 'debt' : 'paid')} 
                                            className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-0 cursor-pointer" 
                                        />
                                        <span className={`text-xs uppercase ${paymentStatus === 'debt' ? 'text-red-700 font-black' : 'text-red-600 font-black'}`}>Ghi nợ NCC</span>
                                        {paymentStatus === 'debt' && wasLastReceiptDebt && (
                                            <span className="text-[9px] font-bold text-red-700 bg-red-100 px-1 py-0.5 rounded border border-red-200 hidden sm:inline-block">
                                                {receiptDebtReason === 'active_debt' ? '(Đang còn nợ)' : receiptDebtReason === 'habitual' ? '(NCC hay nợ)' : '(Đơn trước nợ)'}
                                            </span>
                                        )}
                                    </label>
                                    <div className="relative ml-2 w-48">
                                        <ClipboardList className="absolute left-2 top-1/2 -translate-y-1/2 text-white" size={14}/>
                                        <select 
                                            onChange={(e) => handleImportFromSource(e.target.value)}
                                            className="w-full pl-7 pr-1 py-1.5 border border-black bg-black rounded-lg text-[10px] font-black text-white focus:ring-2 focus:ring-primary focus:outline-none appearance-none uppercase shadow-sm cursor-pointer"
                                        >
                                            <option value="" className="text-white bg-black">Nhập từ nguồn...</option>
                                            <optgroup label="Dự kiến đặt hàng" className="text-white bg-black">
                                                {plannedOrders.map(o => (
                                                    <option key={o.id} value={`planned:${o.id}`} className="text-white bg-black">{o.supplierName} - {o.id.substring(0,5)}</option>
                                                ))}
                                            </optgroup>
                                            <optgroup label="Nhập hàng Trung Quốc" className="text-white bg-black">
                                                {chinaImports.map(o => (
                                                    <option key={o.id} value={`china:${o.id}`} className="text-white bg-black">{o.orderName || o.id.substring(0,5)}</option>
                                                ))}
                                            </optgroup>
                                        </select>
                                    </div>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
                                <div className="relative flex gap-1" ref={supplierDropdownRef}>
                                    <div className="relative flex-1">
                                        <Users className="absolute left-2 top-1/2 -translate-y-1/2 text-black" size={16}/>
                                        <input 
                                            type="text" 
                                            placeholder="Tìm NCC..." 
                                            value={supplierSearchTerm} 
                                            onChange={e => { setSupplierSearchTerm(e.target.value); setIsSupplierDropdownOpen(true); }} 
                                            onFocus={() => setIsSupplierDropdownOpen(true)} 
                                            className="w-full pl-8 pr-7 py-2 border rounded-lg text-sm font-black focus:ring-2 focus:ring-primary outline-none" 
                                        />
                                        {supplierSearchTerm && (
                                            <button 
                                                type="button"
                                                onClick={() => {
                                                    setSupplierSearchTerm('');
                                                    setSelectedSupplierId('');
                                                    setIsSupplierDropdownOpen(false);
                                                }}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-500 p-0.5 rounded-full transition"
                                                title="Xóa tìm kiếm NCC"
                                            >
                                                <X size={14} />
                                            </button>
                                        )}
                                        {isSupplierDropdownOpen && (
                                            <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-xl z-50 max-h-40 overflow-y-auto">
                                                {suppliers.filter(s => {
                                                    const term = (supplierSearchTerm || '').toLowerCase();
                                                    return (s.name || '').toLowerCase().includes(term) || (s.phone || '').includes(term);
                                                }).map(s => (
                                                    <button key={s.id} onClick={() => { setSelectedSupplierId(s.id); setSupplierSearchTerm(s.name); setIsSupplierDropdownOpen(false); }} className="w-full text-left px-2 py-1.5 hover:bg-blue-50 text-[10px] border-b font-black text-black">
                                                        {s.name}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <button onClick={() => setIsSupplierModalOpen(true)} className="p-2 bg-green-100 text-green-600 rounded-lg border hover:bg-green-600 transition shadow-sm">
                                        <Plus size={18}/>
                                    </button>
                                </div>
                                <div className="relative"><Archive className="absolute left-2 top-1/2 -translate-y-1/2 text-black" size={16}/><select value={selectedWarehouseId} onChange={e => setSelectedWarehouseId(e.target.value)} className="w-full pl-8 pr-1 py-2 border rounded-lg text-sm font-black focus:ring-2 focus:ring-primary focus:outline-none appearance-none"><option value="">Kho nhập...</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
                                
                                <div className="relative">
                                    <CreditCard className="absolute left-2 top-1/2 -translate-y-1/2 text-black" size={16}/>
                                    <select 
                                        value={selectedPaymentMethodId} 
                                        onChange={e => setSelectedPaymentMethodId(e.target.value)} 
                                        className="w-full pl-8 pr-1 py-2 border rounded-lg text-sm font-black focus:ring-2 focus:ring-primary focus:outline-none appearance-none" 
                                        disabled={paymentStatus === 'debt'}
                                    >
                                        <option value="">PT Thanh toán...</option>
                                        {paymentMethods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                    </select>
                                </div>
                                {paymentStatus === 'paid' && selectedSupplierId && (
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                    <SupplierBankSelector 
                                        supplier={suppliers.find(s => s.id === selectedSupplierId)}
                                        selectedBankAccountId={selectedBankAccountId}
                                        onSelect={setSelectedBankAccountId}
                                        isCreatingNew={isCreatingNewBank}
                                        setIsCreatingNew={setIsCreatingNewBank}
                                        newBankDetails={newBankDetails}
                                        onNewBankChange={(field, val) => setNewBankDetails(prev => ({...prev, [field]: val}))}
                                        onSaveNewBank={handleSaveNewBank}
                                        theme="dark"
                                    />
                                    </div>
                                )}
                            </div>
                            <DeliveryImageUploadSection
                                images={receiptImages}
                                onChange={setReceiptImages}
                                compact
                                title="Ảnh chụp nhập hàng / Hóa đơn (Phiếu tạo mới)"
                                customerName={supplierSearchTerm || 'Nhà cung cấp'}
                                partnerLabel="Nhà cung cấp"
                            />
                            {receiptImages.length > 0 && todayReceipts.length > 0 && (
                                <div className="p-2.5 rounded-xl bg-amber-50 border-2 border-amber-400 space-y-2 animate-fade-in">
                                    <p className="text-[11px] font-black text-amber-950">
                                        💡 Bạn vừa tải lên {receiptImages.length} ảnh. Nếu bạn muốn gắn ảnh này vào <span className="underline text-red-600">Phiếu nhập hôm nay đã tạo</span> (thay vì phiếu mới), hãy bấm vào tên Nhà cung cấp bên dưới để lưu ngay:
                                    </p>
                                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                        {todayReceipts.slice(0, 12).map((r) => (
                                            <button
                                                key={r.id}
                                                type="button"
                                                onClick={async () => {
                                                    try {
                                                        const existing = r.receiptImages || r.deliveryImages || [];
                                                        const merged = [...existing, ...receiptImages];
                                                        await updateDoc(doc(db, 'goodsReceipts', r.id), {
                                                            receiptImages: merged,
                                                            deliveryImages: merged,
                                                            updatedAt: serverTimestamp()
                                                        });
                                                        setReceiptImages([]);
                                                        setToast({
                                                            message: `Đã lưu ${merged.length} ảnh nhập hàng vào phiếu của NCC "${r.supplierName || 'Nhà cung cấp'}" thành công!`,
                                                            type: 'success',
                                                            duration: 5000
                                                        });
                                                    } catch (err: any) {
                                                        setToast({
                                                            message: 'Lỗi lưu ảnh vào phiếu nhập: ' + (err.message || err),
                                                            type: 'error'
                                                        });
                                                    }
                                                }}
                                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black uppercase flex items-center gap-1 shadow-xs transition active:scale-95 cursor-pointer"
                                            >
                                                <Camera size={12} />
                                                <span>Lưu vào phiếu: {r.supplierName || 'NCC'} ({formatNumber(r.total || 0)}₫)</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="flex gap-2 shrink-0">
                            <div className="relative flex-1">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={18}/>
                                <input 
                                    ref={searchInputRef}
                                    type="text" 
                                    placeholder="GÕ TÊN SẢN PHẨM ĐỂ NHẬP..." 
                                    value={searchTerm} 
                                    onChange={e => {
                                        setSearchTerm(e.target.value);
                                        setCurrentPage(1);
                                    }} 
                                    onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                            setCurrentPage(1);
                                        }
                                    }}
                                    className="w-full pl-11 pr-11 py-3 bg-blue-50/70 border border-blue-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/20 focus:bg-white outline-none font-bold text-base text-slate-900 shadow-sm transition-all placeholder:text-slate-400" 
                                />
                                {searchTerm && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSearchTerm('');
                                            setCurrentPage(1);
                                            searchInputRef.current?.focus();
                                        }}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full bg-slate-200/80 hover:bg-slate-300 active:scale-90 text-slate-600 hover:text-slate-900 transition shadow-2xs cursor-pointer z-10"
                                        title="Xóa nội dung tìm kiếm (X)"
                                        aria-label="Xóa nội dung tìm kiếm"
                                    >
                                        <X size={15} className="stroke-[2.5]" />
                                    </button>
                                )}
                            </div>
                            <button 
                                onClick={() => setIsProductModalOpen(true)} 
                                className="px-3.5 py-2.5 bg-emerald-600 text-white rounded-xl flex items-center hover:bg-emerald-700 transition shadow-sm font-bold text-xs uppercase"
                                title="Tạo sản phẩm mới nhanh"
                            >
                                <PlusCircle size={15} className="mr-1.5"/> TẠO SP
                            </button>
                            {!isFullscreen && (
                                <button onClick={() => setIsFullscreen(true)} className="px-3.5 py-2.5 bg-slate-800 text-white rounded-xl flex items-center hover:bg-slate-900 transition shadow-sm font-bold text-xs uppercase">
                                    <Maximize2 size={15} className="mr-1.5"/> POS
                                </button>
                            )}
                        </div>
                        {suggestedProducts.length > 0 && !searchTerm && (
                            <div className="mb-2">
                                <div className="text-[10px] font-black text-slate-500 uppercase mb-1.5 flex items-center"><Sparkles size={12} className="mr-1 text-yellow-500"/> Gợi ý mặt hàng nên nhập từ NCC này (tồn kho thấp)</div>
                                <div className="flex overflow-x-auto gap-2 pb-2 hide-scrollbar">
                                    {suggestedProducts.map(sp => {
                                        const stock = Object.values(detailedInventory[sp.id] || {}).reduce((s, v) => s + v, 0);
                                        const prevPrice = supplierPriceHistory[sp.id] || sp.importPrice;
                                        return (
                                        <button 
                                            key={sp.id} 
                                            onClick={() => handleRequestAdd(sp, 1, prevPrice, false)}
                                            className="px-3 py-1.5 bg-yellow-50 border border-yellow-300 text-yellow-800 rounded-lg whitespace-nowrap font-black text-[11px] hover:bg-yellow-100 flex flex-col items-start transition-colors"
                                        >
                                            <span className="flex items-center">
                                                <Plus size={12} className="mr-1 opacity-50"/> 
                                                {sp.name}
                                                {sp.shortName && (
                                                    <span className="ml-1.5 px-1.5 py-0.5 bg-amber-100 text-amber-900 text-[9px] font-black rounded border border-amber-300 inline-block">
                                                        {sp.shortName}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="text-[9px] opacity-70 mt-0.5">Tồn: {stock} | Lần trước: {new Intl.NumberFormat('vi-VN').format(prevPrice)}</span>
                                        </button>
                                    )})}
                                </div>
                            </div>
                        )}
                        <div className={`grid gap-2 content-start ${isFullscreen ? 'grid-cols-4 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-8' : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'}`}>
                            {loading ? (
                                <div className="col-span-full flex items-center justify-center h-40">
                                    <Loader className="animate-spin text-primary" size={32}/>
                                </div>
                            ) : paginatedProducts.map(p => (
                                <ImportProductCard 
                                    key={p.id} 
                                    product={p} 
                                    lastSupplierPrice={supplierPriceHistory[p.id]} 
                                    detailedInventory={detailedInventory} 
                                    warehouses={warehouses} 
                                    marketPriceInfo={marketPriceMap[p.id]}
                                    selectedSupplierId={selectedSupplierId}
                                    onAdd={handleRequestAdd} 
                                    onUpdateImportPrice={handleUpdateProductImportPrice} 
                                    onCompare={(prod) => { setSelectedPriceComparisonProduct(prod); setIsPriceComparisonOpen(true); }} 
                                    onTrace={(prod) => { setSelectedLedgerProductId(prod.id); setIsLedgerModalOpen(true); }} 
                                    userRole={userRole} 
                                />
                            ))}
                        </div>
                        <div className="mt-3 flex justify-between items-center border-t pt-3 shrink-0">
                            <div className="text-[10px] font-black text-slate-700 uppercase">Trang {currentPage} / {maxPages}</div>
                            <div className="flex space-x-1">
                                <button 
                                    type="button"
                                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))} 
                                    disabled={currentPage <= 1}
                                    className="p-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-slate-100 rounded-lg text-black font-black transition cursor-pointer"
                                    title="Trang trước"
                                >
                                    <ChevronLeft size={16}/>
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => setCurrentPage(p => Math.min(maxPages, p + 1))} 
                                    disabled={currentPage >= maxPages}
                                    className="p-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-slate-100 rounded-lg text-black font-black transition cursor-pointer"
                                    title="Trang kế tiếp (>)"
                                >
                                    <ChevronRight size={16}/>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div className={`flex flex-col min-h-0 ${isFullscreen ? 'lg:w-[35%]' : isCompactPane ? 'w-full' : 'lg:w-2/5'}`}>
                <div className="bg-white rounded-xl shadow-md flex-1 flex flex-col overflow-hidden border border-slate-200 overflow-y-auto">
                    <div className="bg-slate-900 px-4 py-3 text-white flex justify-between items-center flex-shrink-0 border-b border-slate-800"><h2 className="text-sm font-bold flex items-center uppercase"><Package className="mr-1.5" size={18}/> Giỏ hàng nhập</h2><span className="bg-primary px-2.5 py-0.5 rounded-full text-[10px] font-bold">{receipt.length} SP</span></div>
                    <div className="p-2 space-y-1.5 bg-white border-b border-slate-200">
                        {receipt.length === 0 ? (
                            <div className="h-20 flex flex-col items-center justify-center opacity-30">
                                <Archive size={36} className="mb-1.5 text-slate-500"/>
                                <p className="font-bold text-[10px] text-slate-500 uppercase">Trống</p>
                            </div>
                        ) : (
                            receipt.map((item, idx) => (
                                <div key={item.productId} className={`bg-slate-50/70 p-2.5 rounded-xl border border-slate-200/80 animate-fade-in shadow-2xs ${item.updateImportPrice ? 'border-blue-400 bg-blue-50/40' : ''}`}>
                                    <div className="flex justify-between items-start mb-2 gap-1">
                                        <span className="font-bold text-primary text-sm uppercase leading-tight flex-1 break-words whitespace-normal">{idx+1}. {item.productName}</span>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button 
                                                type="button"
                                                onClick={() => moveItemUp(idx)}
                                                disabled={idx === 0}
                                                className="p-1 rounded bg-slate-200/80 hover:bg-slate-300 text-slate-700 disabled:opacity-25 disabled:cursor-not-allowed transition shadow-2xs active:scale-95"
                                                title="Di chuyển lên trên"
                                            >
                                                <ChevronUp size={14} strokeWidth={2.5}/>
                                            </button>
                                            <button 
                                                type="button"
                                                onClick={() => moveItemDown(idx)}
                                                disabled={idx === receipt.length - 1}
                                                className="p-1 rounded bg-slate-200/80 hover:bg-slate-300 text-slate-700 disabled:opacity-25 disabled:cursor-not-allowed transition shadow-2xs active:scale-95"
                                                title="Di chuyển xuống dưới"
                                            >
                                                <ChevronDown size={14} strokeWidth={2.5}/>
                                            </button>
                                            <button 
                                                type="button"
                                                onClick={() => setReceipt(receipt.filter(i => i.productId !== item.productId))} 
                                                className="text-slate-400 hover:text-red-500 p-1 transition-colors"
                                                title="Xóa khỏi đơn"
                                            >
                                                <X size={16}/>
                                            </button>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3 items-center mb-2">
                                        <div className="flex items-center space-x-1.5">
                                            <button onClick={() => setReceipt(receipt.map(i => i.productId === item.productId ? {...i, quantity: i.quantity - 1} : i).filter(i => i.quantity > 0))} className="p-1.5 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-all active:scale-95"><Minus size={12}/></button>
                                            <input 
                                                type="number" 
                                                value={item.quantity} 
                                                onChange={(e) => setReceipt(receipt.map(i => i.productId === item.productId ? {...i, quantity: Math.max(0, parseInt(e.target.value) || 0)} : i))}
                                                onFocus={(e) => e.target.select()}
                                                className="w-12 text-center font-bold text-lg text-primary bg-transparent border-none focus:ring-0 appearance-none p-0" 
                                            />
                                            <button onClick={() => setReceipt(receipt.map(i => i.productId === item.productId ? {...i, quantity: i.quantity + 1} : i))} className="p-1.5 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-all active:scale-95"><Plus size={12}/></button>
                                        </div>
                                        <div className="text-right relative">
                                            {(() => {
                                                const prod = products.find(p => p.id === item.productId);
                                                const stdPrice = prod ? prod.importPrice : item.originalImportPrice;
                                                const hasStdDiff = stdPrice !== undefined && stdPrice > 0 && item.importPrice !== stdPrice;
                                                const isCheaper = stdPrice !== undefined && item.importPrice < stdPrice;
                                                return (
                                                    <NumericInput 
                                                        value={item.importPrice} 
                                                        onChange={(val) => setReceipt(receipt.map(i => i.productId === item.productId ? {...i, importPrice: val} : i))} 
                                                        className={`w-full p-1.5 border rounded-lg font-bold text-right focus:ring-2 outline-none text-sm shadow-2xs transition-colors ${
                                                            hasStdDiff
                                                                ? (isCheaper
                                                                    ? 'border-2 border-emerald-500 bg-emerald-950 text-emerald-100 ring-1 ring-emerald-400'
                                                                    : 'border-2 border-rose-500 bg-rose-950 text-rose-100 ring-1 ring-rose-400')
                                                                : 'border-slate-700 bg-slate-900 text-white focus:ring-primary/20'
                                                        }`} 
                                                    />
                                                );
                                            })()}
                                             <div className="flex flex-wrap items-center justify-end gap-1.5 mt-1">
                                                {(() => {
                                                    const prod = products.find(p => p.id === item.productId);
                                                    const stdPrice = prod ? prod.importPrice : item.originalImportPrice;
                                                    if (stdPrice === undefined || stdPrice === item.importPrice) return null;
                                                    const isHigher = item.importPrice > stdPrice;
                                                    const diff = Math.abs(item.importPrice - stdPrice);
                                                    const percent = stdPrice > 0 ? (diff / stdPrice) * 100 : 0;
                                                    return (
                                                        <span 
                                                            className={`text-[9px] font-black px-1.5 py-0.5 rounded-md border-2 flex items-center gap-1 shadow-2xs animate-fade-in ${
                                                                isHigher
                                                                    ? 'border-rose-300 bg-rose-100 text-rose-900'
                                                                    : 'border-emerald-300 bg-emerald-100 text-emerald-900'
                                                            }`} 
                                                            title={`Giá chuẩn SP hiện tại: ${formatNumber(stdPrice)} ₫. Đơn này nhập ${isHigher ? 'mắc hơn' : 'rẻ hơn'} ${formatNumber(diff)} ₫`}
                                                        >
                                                            {isHigher ? <AlertCircle size={10} className="text-rose-600 shrink-0"/> : <TrendingDown size={10} className="text-emerald-600 shrink-0"/>}
                                                            <span>{isHigher ? 'Mắc hơn chuẩn: +' : 'Rẻ hơn chuẩn: -'}{formatNumber(diff)}đ</span>
                                                            <span className="text-[8px] font-bold opacity-80">({percent.toFixed(1)}%)</span>
                                                        </span>
                                                    );
                                                })()}
                                                {supplierPriceHistory[item.productId] !== undefined && item.importPrice > supplierPriceHistory[item.productId] && (
                                                    <span className="text-[9px] font-bold text-rose-600 bg-rose-50 px-1 py-0.5 rounded border border-rose-200 flex items-center gap-0.5" title={`Lần trước NCC này: ${formatNumber(supplierPriceHistory[item.productId])} đ`}>
                                                        <TrendingUp size={9}/> +{formatNumber(item.importPrice - supplierPriceHistory[item.productId])}
                                                    </span>
                                                )}
                                                <p className="text-[10px] font-bold text-slate-500">Tổng: {formatNumber(item.importPrice * item.quantity)} ₫</p>
                                            </div>
                                        </div>
                                    </div>
                                    {isAdmin && (() => {
                                        const prod = products.find(p => p.id === item.productId);
                                        const stdPrice = prod ? prod.importPrice : item.originalImportPrice;
                                        const hasStdDiff = stdPrice !== undefined && stdPrice > 0 && item.importPrice !== stdPrice;
                                        const isCheaper = stdPrice !== undefined && item.importPrice < stdPrice;
                                        const diff = stdPrice !== undefined ? Math.abs(item.importPrice - stdPrice) : 0;
                                        return (
                                            <div className={`flex items-center mt-1 p-1.5 rounded-lg border cursor-pointer transition-all ${
                                                item.updateImportPrice 
                                                    ? 'bg-blue-100 border-blue-400 text-blue-900 font-black' 
                                                    : hasStdDiff
                                                    ? (isCheaper
                                                        ? 'bg-emerald-50/90 border-2 border-emerald-300 text-emerald-950 font-bold ring-1 ring-emerald-200' 
                                                        : 'bg-rose-50/90 border-2 border-rose-300 text-rose-950 font-bold ring-1 ring-rose-200')
                                                    : 'bg-white border-slate-200 text-slate-500'
                                            }`}>
                                                <input 
                                                    type="checkbox" 
                                                    id={`pos-up-imp-${item.productId}`} 
                                                    checked={item.updateImportPrice} 
                                                    onChange={e => setReceipt(receipt.map(i => i.productId === item.productId ? {...i, updateImportPrice: e.target.checked} : i))} 
                                                    className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-0 mr-1.5 cursor-pointer" 
                                                />
                                                <label htmlFor={`pos-up-imp-${item.productId}`} className="text-[9px] font-bold uppercase flex-1 cursor-pointer">
                                                    {item.updateImportPrice ? (
                                                        <span>✓ Sẽ cập nhật giá chuẩn SP ({formatNumber(item.importPrice)} ₫)</span>
                                                    ) : hasStdDiff ? (
                                                        <span>{isCheaper ? '📉 Rẻ hơn chuẩn' : '⚠️ Mắc hơn chuẩn'} (-{formatNumber(diff)}đ) - Tích để cập nhật giá chuẩn</span>
                                                    ) : (
                                                        <span>Cập nhật giá chuẩn của SP</span>
                                                    )}
                                                </label>
                                            </div>
                                        );
                                    })()}
                                </div>
                            ))
                        )}
                    </div>
                    <div className="p-3 bg-white flex-shrink-0 shadow-sm border-b border-slate-200 space-y-3">
                        <DeliveryImageUploadSection
                            images={receiptImages}
                            onChange={setReceiptImages}
                            compact
                            title="Ảnh chụp nhập hàng / Hóa đơn"
                            customerName={supplierSearchTerm || 'Nhà cung cấp'}
                            partnerLabel="Nhà cung cấp"
                        />
                        <div className="flex justify-between items-end mb-2.5">
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Thanh toán nhập</span>
                            <span className="font-bold text-primary leading-none text-2xl">{formatNumber(receipt.reduce((s,i) => s + i.importPrice*i.quantity, 0))}<span className="text-xs ml-0.5 font-bold text-slate-500">₫</span></span>
                        </div>
                        <button 
                            onClick={handleInitiateConfirmReceipt} 
                            disabled={isProcessing || receipt.length === 0 || !selectedSupplierId || !selectedWarehouseId} 
                            className={`w-full py-3.5 rounded-xl font-bold text-sm shadow-md active:scale-98 disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 flex items-center justify-center uppercase tracking-tight transition-all text-white ${paymentStatus === 'debt' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-primary hover:bg-primary-hover'}`}
                        >
                            {isProcessing ? <Loader className="animate-spin mr-2" size={18}/> : <Archive className="mr-2" size={18}/>}
                            {paymentStatus === 'debt' ? 'Ghi nợ NCC' : 'Hoàn tất nhập'}
                        </button>
                    </div>
                    <div className="p-3 bg-slate-50 border-t border-slate-200 flex-1 overflow-y-auto pb-20">
                        <div className="space-y-3">
                            <div className="bg-slate-900 p-3.5 rounded-xl border border-slate-700 shadow-md flex justify-between items-center text-white mb-2 sticky top-0 z-10">
                                <div className="flex flex-col">
                                    <div className="flex items-center gap-2">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-tight">Tổng đơn nhập:</span>
                                        <span className="text-xl font-black text-primary">{summaryTodayReceipts.count}</span>
                                    </div>
                                    {summaryTodayReceipts.debt > 0 && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-[11px] font-bold text-rose-400 uppercase tracking-tight">Còn nợ NCC:</span>
                                            <span className="text-sm font-black text-rose-400">{formatNumber(summaryTodayReceipts.debt)} ₫</span>
                                        </div>
                                    )}
                                </div>
                                <div className="text-right">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-tight block">Tiền nhập hôm nay</span>
                                    <span className="text-2xl font-black text-yellow-400">{formatNumber(summaryTodayReceipts.total)} ₫</span>
                                </div>
                            </div>

                            <div className="relative mb-2">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={16}/>
                                <input 
                                    type="text" 
                                    placeholder="Tìm đơn nhập theo tên SP, NCC, kho, người nhập..." 
                                    value={todayReceiptsSearchTerm} 
                                    onChange={e => setTodayReceiptsSearchTerm(e.target.value)} 
                                    className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:border-primary focus:ring-1 focus:ring-primary/20 focus:outline-none shadow-2xs"
                                />
                                {todayReceiptsSearchTerm && (
                                    <button
                                        type="button"
                                        onClick={() => setTodayReceiptsSearchTerm('')}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 active:scale-90 text-slate-500 hover:text-slate-800 transition cursor-pointer z-10"
                                        title="Xóa tìm kiếm (X)"
                                        aria-label="Xóa nội dung tìm kiếm"
                                    >
                                        <X size={14} className="stroke-[2.5]" />
                                    </button>
                                )}
                            </div>

                            {filteredTodayReceipts.length === 0 && (
                                <div className="p-4 text-center text-xs text-slate-400 font-bold bg-white rounded-xl border border-slate-200">
                                    {todayReceiptsSearchTerm.trim() 
                                        ? `Không tìm thấy đơn nhập nào khớp với "${todayReceiptsSearchTerm}"` 
                                        : 'Chưa có đơn nhập nào hôm nay'}
                                </div>
                            )}

                            {filteredTodayReceipts.map((r, receiptIdx) => {
                                // Phối màu chữ luân phiên giúp phân biệt rõ ràng 2 đơn sát nhau như trong danh sách phần bán hàng
                                const isEvenReceipt = receiptIdx % 2 === 0;
                                const supplierTextColor = isEvenReceipt 
                                    ? 'text-yellow-300' // Đơn chẵn: Màu vàng sáng trên nền tối
                                    : 'text-cyan-300';   // Đơn lẻ: Màu xanh ngọc sáng trên nền tối

                                const receiptTime = r.createdAt?.toDate 
                                    ? r.createdAt.toDate().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) 
                                    : '';

                                return (
                                <div key={r.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs hover:shadow-xs hover:border-slate-300 transition-all">
                                    <div className="bg-slate-900 px-3 py-2.5 text-white border-b border-slate-800 space-y-2">
                                        {/* Hàng 1: Tên nhà cung cấp hiển thị đầy đủ, không bị cắt dấu ... + Tổng tiền */}
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                                                <span 
                                                    className={`text-xs sm:text-sm font-black uppercase break-words whitespace-normal leading-snug bg-white/10 px-2.5 py-1 rounded-md tracking-wide shadow-2xs ${supplierTextColor}`}
                                                    title={r.supplierName || 'NCC'}
                                                >
                                                    {r.supplierName || 'NCC'}
                                                </span>
                                                {receiptTime && (
                                                    <span className="text-[10px] text-slate-400 font-mono bg-white/5 px-1.5 py-0.5 rounded">
                                                        {receiptTime}
                                                    </span>
                                                )}
                                                {r.hasInvoice && <span className="bg-blue-600 text-white text-[8px] px-1.5 py-0.5 rounded font-bold uppercase shadow-2xs shrink-0">HĐ ĐỎ</span>}
                                            </div>
                                            <div className="text-right shrink-0">
                                                <span className="text-sm sm:text-base font-black text-amber-300 block leading-tight">
                                                    {formatNumber(r.total)} ₫
                                                </span>
                                            </div>
                                        </div>
                                        
                                        {/* Hàng 2: Thông tin Kho, PTTT, Người tạo, Trạng thái & Cụm nút thao tác */}
                                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-slate-800/80">
                                            <div className="flex flex-wrap gap-1.5 items-center">
                                                <span className="flex items-center text-[9px] font-semibold bg-white/10 px-1.5 py-0.5 rounded"><Archive size={10} className="mr-1"/> {r.warehouseName}</span>
                                                <span className="flex items-center text-[9px] font-semibold bg-white/10 px-1.5 py-0.5 rounded"><CreditCard size={10} className="mr-1"/> {r.paymentMethodName || 'Ghi nợ'}</span>
                                                {r.creatorName && (
                                                    <span className="flex items-center text-[9px] font-semibold bg-white/10 px-1.5 py-0.5 rounded text-slate-300" title="Người lập phiếu"><Users size={10} className="mr-1"/> {r.creatorName}</span>
                                                )}
                                                <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase shadow-2xs ${r.paymentStatus === 'debt' ? 'bg-rose-600 text-white animate-pulse' : 'bg-emerald-600 text-white'}`}>
                                                    {r.paymentStatus === 'debt' ? 'CÒN NỢ' : 'ĐÃ TRẢ'}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1 ml-auto shrink-0">
                                                {(() => {
                                                    const imgs = r.receiptImages || r.deliveryImages || [];
                                                    return (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setViewingImageInitialIdx(0);
                                                                setViewingImageReceiptId(r.id);
                                                            }}
                                                            className={`px-2 py-1 rounded flex items-center gap-1 text-[10px] font-black transition cursor-pointer ${
                                                                imgs.length > 0
                                                                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-xs'
                                                                    : 'bg-white/15 hover:bg-emerald-500 hover:text-white text-white'
                                                            }`}
                                                            title={
                                                                imgs.length > 0
                                                                    ? `Xem ${imgs.length} ảnh nhập hàng / chụp thêm`
                                                                    : 'Chụp / Tải ảnh nhập hàng cho phiếu này'
                                                            }
                                                        >
                                                            <Camera size={12} />
                                                            <span>
                                                                {imgs.length > 0
                                                                    ? `Ảnh (${imgs.length})`
                                                                    : '+Ảnh'}
                                                            </span>
                                                        </button>
                                                    );
                                                })()}
                                                <button onClick={() => { setSelectedReceiptEdit(r); setIsEditModalOpen(true); }} className="p-1 bg-white/15 text-white rounded hover:bg-orange-500 transition" title="Sửa đơn nhập"><Edit size={12}/></button>
                                                <button onClick={() => { setSelectedReceiptDetail(r); setIsDetailModalOpen(true); }} className="p-1 bg-white/15 text-white rounded hover:bg-primary transition" title="Xem chi tiết"><Eye size={12}/></button>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="p-2.5 space-y-2 bg-white">
                                        {r.items?.map((it, idx) => (
                                            <div key={idx} className="flex flex-col border-b border-slate-100 last:border-0 pb-1.5">
                                                <div className="flex justify-between items-start mb-0.5 gap-2">
                                                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                                        <span className="font-bold text-slate-800 text-[11px] uppercase break-words whitespace-normal leading-tight">{it.productName}</span>
                                                        {it.isCombo && <span className="text-[8px] font-bold text-blue-600 bg-blue-50 px-1 rounded uppercase shrink-0">Combo</span>}
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <span className="font-bold text-primary text-[10px] whitespace-nowrap">
                                                            {formatNumber(it.importPrice)} x {it.quantity} = {formatNumber(it.importPrice * it.quantity)} ₫
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                        <ReceiptCardDeliveryImageBar
                                            receipt={r}
                                            onOpenViewer={(idx) => {
                                                setViewingImageInitialIdx(idx);
                                                setViewingImageReceiptId(r.id);
                                            }}
                                        />
                                    </div>
                                </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <PriceComparisonModal 
            isOpen={isPriceComparisonOpen} 
            onClose={() => setIsPriceComparisonOpen(false)} 
            product={selectedPriceComparisonProduct} 
        />
        {isLedgerModalOpen && (
            <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] overflow-hidden flex flex-col border border-slate-200">
                    <div className="p-4 bg-slate-900 text-white flex justify-between items-center border-b border-slate-800">
                        <h2 className="text-xl font-bold uppercase tracking-tight flex items-center">
                            <History className="mr-2" size={22} />
                            Truy vết biến động kho
                        </h2>
                        <button onClick={() => setIsLedgerModalOpen(false)} className="hover:bg-slate-800 p-2 rounded-full transition">
                            <X size={20} />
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
    </div>
  );
};

export default CreateGoodsReceipt;
