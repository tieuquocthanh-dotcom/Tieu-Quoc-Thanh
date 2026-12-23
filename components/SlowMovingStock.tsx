import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  onSnapshot,
  query,
  collectionGroup,
  orderBy,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import {
  Product,
  Manufacturer,
  ProductCategory,
  Warehouse,
  Supplier,
  GoodsReceipt,
  Sale,
} from '../types';
import {
  Loader,
  Search,
  Download,
  History as HistoryIcon,
  TrendingUp,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  X,
  Package,
  AlertTriangle,
  Clock,
  Ban,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import { formatNumber, getLocalYYYYMMDD } from '../utils/formatting';
import { searchVietnameseMatch } from '../utils/vietnameseSearch';
import Pagination from './Pagination';
import PriceComparisonModal from './PriceComparisonModal';
import InventoryLedger from './InventoryLedger';
import RefreshButton from './RefreshButton';
import * as XLSX from 'xlsx';

type SlowStatus = 'never_sold' | 'critical' | 'slow' | 'normal';
type FilterMode = 'all_slow' | 'never_sold' | 'critical' | 'slow' | 'all_stocked';
type SortKey =
  | 'stockValue'
  | 'idleDays'
  | 'daysSinceLastImport'
  | 'stock'
  | 'soldTotal'
  | 'productName'
  | 'daysSinceLastSale';

const toMillisSafe = (val: any): number => {
  if (!val) return 0;
  if (typeof val.toMillis === 'function') {
    try {
      return val.toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof val.toDate === 'function') {
    try {
      return val.toDate().getTime();
    } catch {
      return 0;
    }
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

const formatDateShort = (ms: number | null): string => {
  if (!ms || ms <= 0) return 'Chưa có';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const DAY_MS = 24 * 60 * 60 * 1000;

interface ImportLot {
  dateMs: number;
  qty: number;
  price: number;
  supplierId: string;
  supplierName: string;
  warehouseId?: string;
}

interface SlowMovingItem {
  product: Product;
  productId: string;
  productName: string;
  shortName?: string;
  manufacturerId: string;
  manufacturerName: string;
  categoryId?: string;
  categoryName?: string;
  warehouseBreakdown: { warehouseId: string; warehouseName: string; stock: number }[];
  stock: number;
  importPrice: number;
  sellingPrice: number;
  stockValue: number;
  potentialRevenue: number;
  firstImportMs: number | null;
  lastImportMs: number | null;
  oldestRemainingLotMs: number | null;
  daysSinceFirstImport: number | null;
  daysSinceLastImport: number | null;
  oldestRemainingDays: number | null;
  totalImportedQty: number;
  supplierIds: string[];
  supplierNames: string[];
  lastSupplierName: string;
  lastSaleMs: number | null;
  daysSinceLastSale: number | null;
  soldIn30: number;
  soldIn60: number;
  soldIn90: number;
  soldTotal: number;
  /** Number of days the product has sat without a sale (or since import if never sold) */
  idleDays: number;
  status: SlowStatus;
}

const THRESHOLD_OPTIONS = [30, 60, 90, 120, 180, 365];

const SlowMovingStock: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [inventoryMap, setInventoryMap] = useState<Record<string, Record<string, number>>>({});
  const [goodsReceipts, setGoodsReceipts] = useState<GoodsReceipt[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);

  const [loadedFlags, setLoadedFlags] = useState({
    products: false,
    inventory: false,
    receipts: false,
    sales: false,
  });
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [thresholdDays, setThresholdDays] = useState<number>(60);
  const [filterMode, setFilterMode] = useState<FilterMode>('all_slow');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('all');
  const [selectedManufacturerId, setSelectedManufacturerId] = useState('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [selectedSupplierId, setSelectedSupplierId] = useState('all');

  // Sorting & Pagination
  const [sortKey, setSortKey] = useState<SortKey>('stockValue');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Modals
  const [priceCompareProduct, setPriceCompareProduct] = useState<Product | null>(null);
  const [ledgerProductId, setLedgerProductId] = useState<string | null>(null);

  useEffect(() => {
    const unsubProducts = onSnapshot(
      query(collection(db, 'products'), orderBy('name')),
      (snap) => {
        setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Product)));
        setLoadedFlags((prev) => ({ ...prev, products: true }));
      },
      (err) => {
        console.error('Error loading products:', err);
        setError('Không thể tải danh sách sản phẩm.');
      }
    );

    const unsubManufacturers = onSnapshot(
      query(collection(db, 'manufacturers'), orderBy('name')),
      (snap) => setManufacturers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Manufacturer)))
    );

    const unsubCategories = onSnapshot(
      query(collection(db, 'product_categories'), orderBy('name')),
      (snap) => setCategories(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductCategory)))
    );

    const unsubWarehouses = onSnapshot(
      query(collection(db, 'warehouses'), orderBy('name')),
      (snap) => setWarehouses(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Warehouse)))
    );

    const unsubSuppliers = onSnapshot(
      query(collection(db, 'suppliers'), orderBy('name')),
      (snap) => setSuppliers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Supplier)))
    );

    const unsubInventory = onSnapshot(
      query(collectionGroup(db, 'inventory')),
      (snap) => {
        const map: Record<string, Record<string, number>> = {};
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          const productId = docSnap.ref.parent.parent?.id;
          const warehouseId = data.warehouseId || docSnap.id;
          if (productId && warehouseId && typeof data.stock === 'number') {
            if (!map[productId]) map[productId] = {};
            map[productId][warehouseId] = data.stock;
          }
        });
        setInventoryMap(map);
        setLoadedFlags((prev) => ({ ...prev, inventory: true }));
      },
      (err) => {
        console.error('Error loading inventory:', err);
        setError('Không thể tải dữ liệu tồn kho.');
      }
    );

    const unsubReceipts = onSnapshot(
      collection(db, 'goodsReceipts'),
      (snap) => {
        setGoodsReceipts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as GoodsReceipt)));
        setLoadedFlags((prev) => ({ ...prev, receipts: true }));
      },
      (err) => {
        console.error('Error loading goodsReceipts:', err);
        setError('Không thể tải lịch sử nhập hàng.');
      }
    );

    const unsubSales = onSnapshot(
      collection(db, 'sales'),
      (snap) => {
        setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Sale)));
        setLoadedFlags((prev) => ({ ...prev, sales: true }));
      },
      (err) => {
        console.error('Error loading sales:', err);
        setError('Không thể tải lịch sử bán hàng.');
      }
    );

    return () => {
      unsubProducts();
      unsubManufacturers();
      unsubCategories();
      unsubWarehouses();
      unsubSuppliers();
      unsubInventory();
      unsubReceipts();
      unsubSales();
    };
  }, []);

  const isLoading =
    !loadedFlags.products ||
    !loadedFlags.inventory ||
    !loadedFlags.receipts ||
    !loadedFlags.sales;

  // Reset pagination whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    thresholdDays,
    filterMode,
    searchTerm,
    selectedWarehouseId,
    selectedManufacturerId,
    selectedCategoryId,
    selectedSupplierId,
  ]);

  const analyzedItems = useMemo<SlowMovingItem[]>(() => {
    const nowMs = Date.now();
    const manufacturerMap = new Map(manufacturers.map((m) => [m.id, m.name]));
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    const warehouseMap = new Map(warehouses.map((w) => [w.id, w.name]));
    const supplierMap = new Map(suppliers.map((s) => [s.id, s.name]));

    // 1. Index import lots per product
    const importLotsByProduct = new Map<string, ImportLot[]>();
    for (const receipt of goodsReceipts) {
      const dateMs = toMillisSafe(receipt.createdAt);
      if (!Array.isArray(receipt.items)) continue;
      const supName =
        receipt.supplierName ||
        (receipt.supplierId ? supplierMap.get(receipt.supplierId) : '') ||
        '';
      for (const item of receipt.items) {
        if (!item.productId) continue;
        const qty = Number(item.quantity || 0);
        if (qty <= 0) continue;
        const arr = importLotsByProduct.get(item.productId) || [];
        arr.push({
          dateMs,
          qty,
          price: Number(item.importPrice || 0),
          supplierId: receipt.supplierId || '',
          supplierName: supName,
          warehouseId: receipt.warehouseId,
        });
        importLotsByProduct.set(item.productId, arr);
      }
    }

    // 2. Index sales stats per product (accounting for combo products too)
    const comboComponentsMap = new Map<string, { productId: string; quantity: number }[]>();
    for (const p of products) {
      if (p.isCombo && Array.isArray(p.comboItems) && p.comboItems.length > 0) {
        comboComponentsMap.set(
          p.id,
          p.comboItems.map((c) => ({
            productId: c.productId,
            quantity: Number(c.quantity || 1),
          }))
        );
      }
    }

    const salesStats = new Map<
      string,
      { lastSaleMs: number | null; sold30: number; sold60: number; sold90: number; soldTotal: number }
    >();

    const recordSale = (productId: string, qty: number, dateMs: number) => {
      if (!productId || qty <= 0) return;
      let stat = salesStats.get(productId);
      if (!stat) {
        stat = { lastSaleMs: null, sold30: 0, sold60: 0, sold90: 0, soldTotal: 0 };
        salesStats.set(productId, stat);
      }
      stat.soldTotal += qty;
      if (dateMs > 0) {
        if (stat.lastSaleMs === null || dateMs > stat.lastSaleMs) {
          stat.lastSaleMs = dateMs;
        }
        const ageDays = (nowMs - dateMs) / DAY_MS;
        if (ageDays <= 30) stat.sold30 += qty;
        if (ageDays <= 60) stat.sold60 += qty;
        if (ageDays <= 90) stat.sold90 += qty;
      }
    };

    for (const sale of sales) {
      if (sale.status === 'cancelled' || sale.status === 'canceled') continue;
      const dateMs = toMillisSafe(sale.createdAt);
      if (!Array.isArray(sale.items)) continue;
      for (const item of sale.items) {
        const qty = Number(item.quantity || 0);
        if (!item.productId || qty <= 0) continue;
        recordSale(item.productId, qty, dateMs);
        const comboChildren = comboComponentsMap.get(item.productId);
        if (comboChildren) {
          for (const child of comboChildren) {
            recordSale(child.productId, qty * child.quantity, dateMs);
          }
        }
      }
    }

    const criticalThreshold = Math.max(thresholdDays * 2, 180);

    const results: SlowMovingItem[] = [];

    for (const product of products) {
      const whStocksObj = inventoryMap[product.id] || {};
      const breakdown: { warehouseId: string; warehouseName: string; stock: number }[] = [];
      let totalStock = 0;

      for (const [whId, rawStock] of Object.entries(whStocksObj)) {
        const st = Number(rawStock || 0);
        if (st > 0) {
          if (selectedWarehouseId === 'all' || whId === selectedWarehouseId) {
            breakdown.push({
              warehouseId: whId,
              warehouseName: warehouseMap.get(whId) || 'Kho khác',
              stock: st,
            });
            totalStock += st;
          }
        }
      }

      // Only analyze products that still have stock > 0
      if (totalStock <= 0) continue;

      breakdown.sort((a, b) => b.stock - a.stock);

      const lots = (importLotsByProduct.get(product.id) || [])
        .filter((l) => l.dateMs > 0)
        .sort((a, b) => b.dateMs - a.dateMs); // newest first

      const allLots = importLotsByProduct.get(product.id) || [];
      const supplierIdSet = new Set<string>();
      const supplierNameSet = new Set<string>();
      let totalImportedQty = 0;
      for (const l of allLots) {
        totalImportedQty += l.qty;
        if (l.supplierId) supplierIdSet.add(l.supplierId);
        if (l.supplierName) supplierNameSet.add(l.supplierName);
      }

      const lastImportMs = lots.length > 0 ? lots[0].dateMs : null;
      const firstImportMs = lots.length > 0 ? lots[lots.length - 1].dateMs : null;
      const lastSupplierName = lots.length > 0 ? lots[0].supplierName : '';

      // Estimate the age of the oldest remaining batch (reverse-FIFO from newest receipt)
      let oldestRemainingLotMs: number | null = null;
      if (lots.length > 0) {
        let remainingToAccount = totalStock;
        for (const lot of lots) {
          oldestRemainingLotMs = lot.dateMs;
          remainingToAccount -= lot.qty;
          if (remainingToAccount <= 0) break;
        }
      }

      const createdAtMs = toMillisSafe(product.createdAt) || null;
      const effectiveImportFallbackMs = firstImportMs || lastImportMs || createdAtMs;

      const sStat = salesStats.get(product.id);
      const lastSaleMs = sStat?.lastSaleMs ?? null;
      const sold30 = sStat?.sold30 ?? 0;
      const sold60 = sStat?.sold60 ?? 0;
      const sold90 = sStat?.sold90 ?? 0;
      const soldTotal = sStat?.soldTotal ?? 0;

      const daysSinceFirstImport =
        firstImportMs !== null ? Math.max(0, Math.floor((nowMs - firstImportMs) / DAY_MS)) : null;
      const daysSinceLastImport =
        lastImportMs !== null ? Math.max(0, Math.floor((nowMs - lastImportMs) / DAY_MS)) : null;
      const oldestRemainingDays =
        oldestRemainingLotMs !== null
          ? Math.max(0, Math.floor((nowMs - oldestRemainingLotMs) / DAY_MS))
          : daysSinceFirstImport;
      const daysSinceLastSale =
        lastSaleMs !== null ? Math.max(0, Math.floor((nowMs - lastSaleMs) / DAY_MS)) : null;

      // Determine idleDays:
      // - If never sold -> age since first import (or product creation)
      // - If sold before -> days since last sale
      const idleDays =
        soldTotal === 0 || daysSinceLastSale === null
          ? effectiveImportFallbackMs
            ? Math.max(0, Math.floor((nowMs - effectiveImportFallbackMs) / DAY_MS))
            : 0
          : daysSinceLastSale;

      let status: SlowStatus = 'normal';
      if (soldTotal === 0 && idleDays >= thresholdDays) {
        status = 'never_sold';
      } else if (idleDays >= criticalThreshold) {
        status = 'critical';
      } else if (idleDays >= thresholdDays) {
        status = 'slow';
      }

      const importPrice = Number(product.importPrice || (lots[0]?.price ?? 0) || 0);
      const sellingPrice = Number(product.sellingPrice || 0);

      results.push({
        product,
        productId: product.id,
        productName: product.name,
        shortName: product.shortName,
        manufacturerId: product.manufacturerId || '',
        manufacturerName: manufacturerMap.get(product.manufacturerId) || 'Không rõ',
        categoryId: product.categoryId,
        categoryName:
          (product.categoryId ? categoryMap.get(product.categoryId) : undefined) ||
          product.categoryName ||
          '',
        warehouseBreakdown: breakdown,
        stock: totalStock,
        importPrice,
        sellingPrice,
        stockValue: totalStock * importPrice,
        potentialRevenue: totalStock * sellingPrice,
        firstImportMs,
        lastImportMs,
        oldestRemainingLotMs,
        daysSinceFirstImport,
        daysSinceLastImport,
        oldestRemainingDays,
        totalImportedQty,
        supplierIds: Array.from(supplierIdSet),
        supplierNames: Array.from(supplierNameSet),
        lastSupplierName,
        lastSaleMs,
        daysSinceLastSale,
        soldIn30: sold30,
        soldIn60: sold60,
        soldIn90: sold90,
        soldTotal,
        idleDays,
        status,
      });
    }

    return results;
  }, [
    products,
    manufacturers,
    categories,
    warehouses,
    suppliers,
    inventoryMap,
    goodsReceipts,
    sales,
    selectedWarehouseId,
    thresholdDays,
  ]);

  // Apply entity & search filters first (used by KPI cards so numbers stay aligned)
  const entityFilteredItems = useMemo(() => {
    const q = searchTerm.trim();
    return analyzedItems.filter((item) => {
      if (selectedManufacturerId !== 'all' && item.manufacturerId !== selectedManufacturerId) {
        return false;
      }
      if (selectedCategoryId !== 'all' && item.categoryId !== selectedCategoryId) {
        return false;
      }
      if (selectedSupplierId !== 'all' && !item.supplierIds.includes(selectedSupplierId)) {
        return false;
      }
      if (q) {
        const matchName = searchVietnameseMatch(item.productName, q);
        const matchShort = item.shortName ? searchVietnameseMatch(item.shortName, q) : false;
        const matchMfg = searchVietnameseMatch(item.manufacturerName, q);
        if (!matchName && !matchShort && !matchMfg) return false;
      }
      return true;
    });
  }, [
    analyzedItems,
    selectedManufacturerId,
    selectedCategoryId,
    selectedSupplierId,
    searchTerm,
  ]);

  // Summary metrics across currently filtered warehouse/entity scope
  const summary = useMemo(() => {
    let slowCount = 0;
    let slowCapital = 0;
    let slowUnits = 0;
    let neverSoldCount = 0;
    let neverSoldCapital = 0;
    let criticalCount = 0;
    let criticalCapital = 0;
    let normalCount = 0;

    for (const item of entityFilteredItems) {
      if (item.status === 'never_sold') {
        neverSoldCount++;
        neverSoldCapital += item.stockValue;
        slowCount++;
        slowCapital += item.stockValue;
        slowUnits += item.stock;
      } else if (item.status === 'critical') {
        criticalCount++;
        criticalCapital += item.stockValue;
        slowCount++;
        slowCapital += item.stockValue;
        slowUnits += item.stock;
      } else if (item.status === 'slow') {
        slowCount++;
        slowCapital += item.stockValue;
        slowUnits += item.stock;
      } else {
        normalCount++;
      }
    }

    return {
      slowCount,
      slowCapital,
      slowUnits,
      neverSoldCount,
      neverSoldCapital,
      criticalCount,
      criticalCapital,
      normalCount,
      totalStocked: entityFilteredItems.length,
    };
  }, [entityFilteredItems]);

  // Apply status filter mode + sorting
  const displayedItems = useMemo(() => {
    const filtered = entityFilteredItems.filter((item) => {
      if (filterMode === 'all_slow') return item.status !== 'normal';
      if (filterMode === 'never_sold') return item.status === 'never_sold';
      if (filterMode === 'critical') return item.status === 'critical';
      if (filterMode === 'slow') return item.status === 'slow';
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'productName') {
        cmp = a.productName.localeCompare(b.productName, 'vi');
      } else if (sortKey === 'daysSinceLastImport') {
        cmp = (a.daysSinceLastImport ?? -1) - (b.daysSinceLastImport ?? -1);
      } else if (sortKey === 'daysSinceLastSale') {
        const aVal = a.daysSinceLastSale ?? Number.MAX_SAFE_INTEGER;
        const bVal = b.daysSinceLastSale ?? Number.MAX_SAFE_INTEGER;
        cmp = aVal - bVal;
      } else {
        cmp = Number(a[sortKey] ?? 0) - Number(b[sortKey] ?? 0);
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [entityFilteredItems, filterMode, sortKey, sortDirection]);

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return displayedItems.slice(start, start + pageSize);
  }, [displayedItems, currentPage, pageSize]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirection(key === 'productName' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey === key) {
      return sortDirection === 'asc' ? (
        <ArrowUp size={13} className="text-primary inline ml-1 shrink-0" />
      ) : (
        <ArrowDown size={13} className="text-primary inline ml-1 shrink-0" />
      );
    }
    return (
      <ArrowUpDown
        size={13}
        className="text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity inline ml-1 shrink-0"
      />
    );
  };

  const getStatusMeta = (status: SlowStatus) => {
    if (status === 'never_sold') {
      return {
        label: 'Chưa từng bán',
        textClass: 'text-red-700 font-bold',
        rowClass: 'bg-red-50/40',
      };
    }
    if (status === 'critical') {
      return {
        label: 'Ế nặng',
        textClass: 'text-rose-700 font-bold',
        rowClass: 'bg-rose-50/30',
      };
    }
    if (status === 'slow') {
      return {
        label: 'Bán chậm',
        textClass: 'text-amber-700 font-bold',
        rowClass: 'bg-amber-50/25',
      };
    }
    return {
      label: 'Bình thường',
      textClass: 'text-emerald-700 font-semibold',
      rowClass: '',
    };
  };

  const handleResetFilters = () => {
    setSearchTerm('');
    setSelectedWarehouseId('all');
    setSelectedManufacturerId('all');
    setSelectedCategoryId('all');
    setSelectedSupplierId('all');
    setFilterMode('all_slow');
    setThresholdDays(60);
  };

  const handleExportExcel = () => {
    if (displayedItems.length === 0) return;
    const rows = displayedItems.map((item, idx) => ({
      STT: idx + 1,
      'Sản phẩm': item.productName,
      'Tên viết tắt': item.shortName || '',
      'Hãng SX': item.manufacturerName,
      'Loại SP': item.categoryName || '',
      'Trạng thái': getStatusMeta(item.status).label,
      'Tồn kho': item.stock,
      'Chi tiết kho': item.warehouseBreakdown
        .map((w) => `${w.warehouseName}: ${w.stock}`)
        .join(' | '),
      'Giá vốn (đ)': item.importPrice,
      'Vốn tồn đọng (đ)': item.stockValue,
      'Giá bán (đ)': item.sellingPrice,
      'Nhập đầu tiên': formatDateShort(item.firstImportMs),
      'Nhập gần nhất': formatDateShort(item.lastImportMs),
      'Lô tồn lâu nhất (ước tính)': formatDateShort(item.oldestRemainingLotMs),
      'Bán gần nhất': item.lastSaleMs ? formatDateShort(item.lastSaleMs) : 'Chưa từng bán',
      'Số ngày chưa bán': item.idleDays,
      'Đã bán 30 ngày': item.soldIn30,
      'Đã bán 90 ngày': item.soldIn90,
      'Tổng đã bán': item.soldTotal,
      'NCC gần nhất': item.lastSupplierName || '',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'HangTonDong');
    XLSX.writeFile(
      wb,
      `Hang_Ton_Dong_${thresholdDays}ngay_${getLocalYYYYMMDD(new Date())}.xlsx`
    );
  };

  const criticalThreshold = Math.max(thresholdDays * 2, 180);

  return (
    <div className="p-3 sm:p-5 space-y-4 max-w-[1600px] mx-auto">
      {/* Modals */}
      <PriceComparisonModal
        isOpen={!!priceCompareProduct}
        onClose={() => setPriceCompareProduct(null)}
        product={priceCompareProduct}
      />

      {ledgerProductId && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[200] p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] overflow-hidden flex flex-col border border-slate-200">
            <div className="p-4 bg-slate-900 text-white flex justify-between items-center border-b border-slate-800 shrink-0">
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                <HistoryIcon size={20} />
                <span>Truy vết nhập - bán - chuyển kho</span>
              </h2>
              <button
                type="button"
                onClick={() => setLedgerProductId(null)}
                className="hover:bg-slate-700 p-2 rounded-lg transition cursor-pointer"
                aria-label="Đóng"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-slate-50">
              <InventoryLedger initialProductId={ledgerProductId} />
            </div>
            <div className="p-3 bg-white border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setLedgerProductId(null)}
                className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-sm font-semibold transition cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Hàng tồn đọng &amp; Hàng ế
          </h1>
          <RefreshButton targetView="slowMovingStock" label="Hàng tồn đọng" size="sm" />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetFilters}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer"
            title="Đặt lại bộ lọc"
          >
            <RotateCcw size={15} />
            <span>Đặt lại</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={displayedItems.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download size={16} />
            <span>Xuất Excel</span>
          </button>
        </div>
      </div>

      {/* Threshold bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-slate-900">
            Ngưỡng đánh giá hàng bán chậm
          </div>
          <p className="text-xs text-slate-500">
            Liệt kê sản phẩm còn tồn kho nhưng đã không bán được từ {thresholdDays} ngày trở lên
            (hoặc chưa từng bán từ lúc nhập). Mức ế nặng tính từ {criticalThreshold} ngày.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full shrink-0">
          {THRESHOLD_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setThresholdDays(days)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                thresholdDays === days
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {days === 365 ? '1 năm' : `${days} ngày`}
            </button>
          ))}
        </div>
      </div>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Vốn đang bị chôn</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {formatNumber(summary.slowCapital)} ₫
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.slowCount} sản phẩm · {formatNumber(summary.slowUnits)} tồn
          </div>
        </div>

        <button
          type="button"
          onClick={() => setFilterMode(filterMode === 'never_sold' ? 'all_slow' : 'never_sold')}
          className={`text-left border rounded-xl p-4 transition-colors cursor-pointer ${
            filterMode === 'never_sold'
              ? 'bg-red-50 border-red-300'
              : 'bg-white border-slate-200 hover:border-red-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-red-700">
            <span>Chưa bán được cái nào</span>
            <Ban size={15} className="shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-red-700 mt-1 tabular-nums">
            {summary.neverSoldCount} SP
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Vốn: {formatNumber(summary.neverSoldCapital)} ₫
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode(filterMode === 'critical' ? 'all_slow' : 'critical')}
          className={`text-left border rounded-xl p-4 transition-colors cursor-pointer ${
            filterMode === 'critical'
              ? 'bg-rose-50 border-rose-300'
              : 'bg-white border-slate-200 hover:border-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-rose-700">
            <span>Ế nặng (≥ {criticalThreshold} ngày)</span>
            <AlertTriangle size={15} className="shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-rose-700 mt-1 tabular-nums">
            {summary.criticalCount} SP
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Vốn: {formatNumber(summary.criticalCapital)} ₫
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode(filterMode === 'all_stocked' ? 'all_slow' : 'all_stocked')}
          className={`text-left border rounded-xl p-4 transition-colors cursor-pointer ${
            filterMode === 'all_stocked'
              ? 'bg-blue-50 border-blue-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
            <span>Tỷ lệ hàng tồn đọng</span>
            <Clock size={15} className="shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {summary.totalStocked > 0
              ? `${Math.round((summary.slowCount / summary.totalStocked) * 100)}%`
              : '0%'}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.slowCount} / {summary.totalStocked} SP đang còn hàng
          </div>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto">
          {(
            [
              { id: 'all_slow', label: `Tất cả hàng ế (${summary.slowCount})` },
              { id: 'never_sold', label: `Chưa từng bán (${summary.neverSoldCount})` },
              { id: 'critical', label: `Ế nặng (${summary.criticalCount})` },
              {
                id: 'slow',
                label: `Bán chậm (${summary.slowCount - summary.neverSoldCount - summary.criticalCount})`,
              },
              { id: 'all_stocked', label: `Toàn bộ còn tồn (${summary.totalStocked})` },
            ] as { id: FilterMode; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filterMode === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm tên SP, hãng..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-primary focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Xóa tìm kiếm"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <select
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả kho</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>

          <select
            value={selectedManufacturerId}
            onChange={(e) => setSelectedManufacturerId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả hãng SX</option>
            {manufacturers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả loại SP</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={selectedSupplierId}
            onChange={(e) => setSelectedSupplierId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả NCC</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Content */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader className="animate-spin text-primary" size={28} />
            <span className="text-sm font-medium">
              Đang phân tích lịch sử nhập hàng, bán hàng và tồn kho...
            </span>
          </div>
        ) : error ? (
          <div className="p-10 text-center text-red-600 text-sm font-semibold">{error}</div>
        ) : displayedItems.length === 0 ? (
          <div className="p-12 text-center text-slate-500 space-y-2">
            {filterMode === 'all_slow' ? (
              <>
                <CheckCircle2 size={36} className="mx-auto text-emerald-500" />
                <div className="text-base font-semibold text-slate-900">
                  Không có sản phẩm nào tồn đọng từ {thresholdDays} ngày trở lên
                </div>
                <p className="text-sm">
                  Thử giảm ngưỡng ngày hoặc chọn &ldquo;Toàn bộ còn tồn&rdquo; để xem tất cả mặt hàng.
                </p>
              </>
            ) : (
              <>
                <Package size={36} className="mx-auto text-slate-300" />
                <div className="text-base font-semibold text-slate-900">
                  Không tìm thấy sản phẩm phù hợp
                </div>
                <p className="text-sm">Vui lòng thử đổi bộ lọc tìm kiếm hoặc kho hàng.</p>
              </>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {paginatedItems.map((item) => {
                const statusMeta = getStatusMeta(item.status);
                return (
                  <div
                    key={`m-${item.productId}`}
                    className={`p-3.5 space-y-2.5 ${statusMeta.rowClass}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 leading-snug break-words">
                          {item.productName}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                          <span>{item.manufacturerName}</span>
                          {item.categoryName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.categoryName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className={statusMeta.textClass}>{statusMeta.label}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-base font-bold text-slate-900">
                          {item.idleDays} ngày
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.soldTotal === 0 ? 'Chưa bán' : 'Chưa bán lại'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums pt-2 border-t border-slate-100">
                      <div>
                        Tồn: <strong className="text-slate-900">{formatNumber(item.stock)}</strong>
                      </div>
                      <div className="text-right">
                        Vốn: <strong className="text-slate-900">{formatNumber(item.stockValue)} ₫</strong>
                      </div>
                      <div>
                        Nhập cuối: <strong>{formatDateShort(item.lastImportMs)}</strong>
                      </div>
                      <div className="text-right">
                        Bán cuối:{' '}
                        <strong>
                          {item.lastSaleMs ? formatDateShort(item.lastSaleMs) : 'Chưa bán'}
                        </strong>
                      </div>
                    </div>

                    {item.warehouseBreakdown.length > 0 && (
                      <div className="text-xs text-slate-500">
                        {item.warehouseBreakdown
                          .map((w) => `${w.warehouseName}: ${w.stock}`)
                          .join(' · ')}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setLedgerProductId(item.productId)}
                        className="flex-1 min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <HistoryIcon size={14} />
                        <span>Truy vết kho</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPriceCompareProduct(item.product)}
                        className="flex-1 min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <TrendingUp size={14} />
                        <span>Lịch sử giá</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[980px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th
                      onClick={() => handleSort('productName')}
                      className="px-4 py-3 cursor-pointer hover:bg-slate-100 group select-none"
                    >
                      Sản phẩm {renderSortIcon('productName')}
                    </th>
                    <th className="px-3 py-3 text-left">Tình trạng</th>
                    <th
                      onClick={() => handleSort('stock')}
                      className="px-3 py-3 text-right cursor-pointer hover:bg-slate-100 group select-none whitespace-nowrap"
                    >
                      Tồn kho {renderSortIcon('stock')}
                    </th>
                    <th
                      onClick={() => handleSort('stockValue')}
                      className="px-3 py-3 text-right cursor-pointer hover:bg-slate-100 group select-none whitespace-nowrap"
                    >
                      Vốn tồn đọng {renderSortIcon('stockValue')}
                    </th>
                    <th
                      onClick={() => handleSort('daysSinceLastImport')}
                      className="px-3 py-3 text-right cursor-pointer hover:bg-slate-100 group select-none whitespace-nowrap"
                    >
                      Lần nhập gần nhất {renderSortIcon('daysSinceLastImport')}
                    </th>
                    <th
                      onClick={() => handleSort('daysSinceLastSale')}
                      className="px-3 py-3 text-right cursor-pointer hover:bg-slate-100 group select-none whitespace-nowrap"
                    >
                      Lần bán gần nhất {renderSortIcon('daysSinceLastSale')}
                    </th>
                    <th
                      onClick={() => handleSort('idleDays')}
                      className="px-3 py-3 text-right cursor-pointer hover:bg-slate-100 group select-none whitespace-nowrap"
                    >
                      Số ngày ế {renderSortIcon('idleDays')}
                    </th>
                    <th
                      onClick={() => handleSort('soldTotal')}
                      className="px-3 py-3 text-right cursor-pointer hover:bg-slate-100 group select-none whitespace-nowrap"
                    >
                      Đã bán {renderSortIcon('soldTotal')}
                    </th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedItems.map((item) => {
                    const statusMeta = getStatusMeta(item.status);
                    return (
                      <tr
                        key={item.productId}
                        className={`hover:bg-slate-50 transition-colors ${statusMeta.rowClass}`}
                      >
                        <td className="px-4 py-3 max-w-[300px]">
                          <div className="font-semibold text-slate-900 leading-snug">
                            {item.productName}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                            <span>{item.manufacturerName}</span>
                            {item.categoryName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{item.categoryName}</span>
                              </>
                            )}
                            {item.lastSupplierName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>NCC: {item.lastSupplierName}</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs">
                          <span className={statusMeta.textClass}>{statusMeta.label}</span>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {formatNumber(item.stock)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.warehouseBreakdown
                              .map((w) => `${w.warehouseName}: ${w.stock}`)
                              .join(' · ')}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {formatNumber(item.stockValue)} ₫
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Giá vốn: {formatNumber(item.importPrice)} ₫
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          <div className="text-slate-800 font-medium">
                            {formatDateShort(item.lastImportMs)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.oldestRemainingLotMs &&
                            item.oldestRemainingLotMs !== item.lastImportMs
                              ? `Lô tồn cũ: ${formatDateShort(item.oldestRemainingLotMs)}`
                              : item.daysSinceLastImport !== null
                                ? `${item.daysSinceLastImport} ngày trước`
                                : 'Không rõ ngày nhập'}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          {item.lastSaleMs ? (
                            <>
                              <div className="text-slate-800 font-medium">
                                {formatDateShort(item.lastSaleMs)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {item.daysSinceLastSale} ngày trước
                              </div>
                            </>
                          ) : (
                            <span className="text-xs font-semibold text-red-600">
                              Chưa từng bán
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          <span
                            className={`text-sm font-bold ${
                              item.status === 'never_sold' || item.status === 'critical'
                                ? 'text-red-700'
                                : item.status === 'slow'
                                  ? 'text-amber-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {item.idleDays} ngày
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-800">
                            {formatNumber(item.soldTotal)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            30d: {item.soldIn30} · 90d: {item.soldIn90}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setLedgerProductId(item.productId)}
                              className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                              title="Truy vết lịch sử nhập - bán - chuyển kho"
                            >
                              <HistoryIcon size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPriceCompareProduct(item.product)}
                              className="p-2 text-orange-600 hover:bg-orange-50 rounded-lg transition cursor-pointer"
                              title="Xem lịch sử giá nhập & nhà cung cấp"
                            >
                              <TrendingUp size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-3 border-t border-slate-100">
              <Pagination
                currentPage={currentPage}
                pageSize={pageSize}
                totalItems={displayedItems.length}
                onPageChange={setCurrentPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default SlowMovingStock;
