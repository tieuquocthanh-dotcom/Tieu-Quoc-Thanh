import { Timestamp } from "firebase/firestore";

export interface ComboItem {
  productId: string;
  quantity: number;
  productName?: string;
}

export interface ProductCategory {
  id: string;
  name: string;
  description?: string;
  createdAt?: Timestamp;
}

export interface Product {
  id: string;
  name: string;
  shortName?: string;
  manufacturerId: string;
  manufacturerName?: string;
  categoryId?: string;
  categoryName?: string;
  importPrice: number;
  sellingPrice: number;
  warningThreshold: number;
  outsideStockWarningThreshold?: number;
  totalInvoicedStock?: number;
  isCombo?: boolean;
  comboItems?: ComboItem[];
  createdAt?: Timestamp;
}

export interface Warehouse {
  id: string;
  name: string;
}

export interface Manufacturer {
  id: string;
  name: string;
}

export interface SupplierBankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  contactPerson?: string;
  bankAccounts?: SupplierBankAccount[];
}

export interface PaymentMethod {
  id: string;
  name: string;
  balance: number;
}

export interface GoodsReceipt {
  id: string;
  supplierId: string;
  supplierName?: string;
  warehouseId: string;
  warehouseName?: string;
  items: GoodsReceiptItem[];
  totalAmount: number;
  discount: number;
  finalAmount: number;
  amountPaid: number;
  paymentStatus: 'paid' | 'debt';
  paymentMethodId: string;
  paymentMethodName?: string;
  notes?: string;
  hasInvoice?: boolean;
  total?: number;
  productIds?: string[];
  paidAt?: Timestamp;
  wasOriginallyDebt?: boolean;
  paymentHistory?: any[];
  receiptImages?: string[];
  deliveryImages?: string[];
  creatorName?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GoodsReceiptItem {
  productId: string;
  productName: string;
  quantity: number;
  importPrice: number;
  totalPrice?: number;
  isCombo?: boolean;
}

export interface Sale {
  id: string;
  customerId: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  partnerType?: 'customer' | 'supplier';
  supplierId?: string;
  supplierName?: string;
  warehouseId: string;
  warehouseName?: string;
  items: SaleItem[];
  totalAmount: number;
  discount: number;
  finalAmount: number;
  amountPaid: number;
  paymentStatus: 'paid' | 'debt';
  paymentMethodId: string;
  paymentMethodName?: string;
  shipperId?: string;
  shipperName?: string;
  shippingFee?: number;
  shippingStatus?: string;
  shippingPayer?: string;
  deliveryImages?: string[];
  status?: string;
  issueInvoice?: boolean;
  total?: number;
  productIds?: string[];
  notes?: string;
  note?: string;
  creatorName?: string;
  paidAt?: Timestamp;
  wasOriginallyDebt?: boolean;
  paymentHistory?: any[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SaleItem {
  productId: string;
  productName: string;
  name?: string;
  quantity: number;
  price: number;
  importPrice: number;
  isCombo?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  type?: 'retail' | 'wholesale';
}

export interface Shipper {
  id: string;
  name: string;
  phone?: string;
}

export interface PaymentLog {
  id: string;
  paymentMethodId: string;
  amount: number;
  type: 'in' | 'out' | 'deposit' | 'withdraw' | 'transfer_in' | 'transfer_out' | 'sale' | 'receipt' | 'refund';
  referenceId: string;
  referenceType: 'sale' | 'receipt' | 'other' | 'transfer';
  createdAt: Timestamp;
  note?: string;
  relatedId?: string;
  relatedType?: string;
  creatorName?: string;
  balanceAfter?: number;
}

export type PlannedOrderStatus = 'pending' | 'ordered' | 'shipped' | 'received_full' | 'received_missing' | 'completed';

export interface PlannedOrderItem {
  productId: string;
  productName: string;
  quantity: number;
}

export interface PlannedOrder {
  id: string;
  orderName?: string;
  supplierId: string;
  supplierName: string;
  items: PlannedOrderItem[];
  status: PlannedOrderStatus;
  createdAt: Timestamp;
  createdBy?: string | null;
  creatorName?: string;
  updatedAt?: Timestamp;
  updatedBy?: string | null;
  updatedByName?: string;
  note?: string;
}

export interface ChinaImport {
  id: string;
  orderName?: string;
  shippingFeeCN: number;
  exchangeRate: number;
  shippingFeeVN: number;
  shippingFeeExtra: number;
  currencyExchangeFee?: number;
  items: ChinaImportItem[];
  status: ChinaImportStatus;
  createdAt: Timestamp;
  importDate?: Timestamp;
  note?: string;
  totalCostCNY?: number;
  totalCostVND?: number;
}

export interface ChinaImportItem {
  productId: string;
  productName: string;
  quantity: number;
  priceCNY: number;
  totalCNY?: number;
}

export type ChinaImportStatus = 'ordered' | 'placed' | 'paid' | 'importing' | 'imported';

export interface PaymentHistoryEntry {
  id?: string;
  amount: number;
  paymentMethodId?: string;
  paymentMethodName?: string;
  createdAt?: Timestamp;
  date?: Timestamp;
  creatorName?: string;
  note?: string;
  supplierBankAccountId?: string;
  supplierBankDetails?: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
}

export interface ProductInvoiceItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice?: number;
  vatRate?: number;
  notes?: string;
}

export interface ProductInvoice {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  supplierId?: string;
  supplierName?: string;
  items: ProductInvoiceItem[];
  totalQuantity: number;
  totalAmount?: number;
  notes?: string;
  createdAt: any;
  creatorName?: string;
}

export interface ProductInvoiceExportItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice?: number;
  notes?: string;
}

export interface ProductInvoiceExport {
  id: string;
  exportNumber: string;
  exportDate: string;
  creatorName: string;
  creatorId?: string;
  customerName?: string;
  items: ProductInvoiceExportItem[];
  totalQuantity: number;
  totalAmount?: number;
  notes?: string;
  createdAt: any;
  updatedAt?: any;
  lastEditorName?: string;
}

export type ConsignmentStatus = 'received' | 'sold' | 'paid' | 'returned';

export interface ConsignmentPayout {
  id?: string;
  amount: number;
  date: any; // YYYY-MM-DD or Timestamp
  paymentMethodId?: string;
  paymentMethodName?: string;
  note?: string;
  creatorName?: string;
  createdAt?: any;
}

export interface ConsignmentItem {
  id: string;
  code?: string;
  productName: string;
  category?: string; // Cốt vợt, Mặt vợt, Giày, Phụ kiện, Bàn, Khác
  condition?: string; // Mới 99%, Lướt đẹp, Trầy nhẹ...
  images?: string[];

  // Khách gửi
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerBankDetails?: string; // STK, Ngân hàng, Chủ TK

  // Tiếp nhận & Giá gửi bán
  receivedDate: string; // YYYY-MM-DD
  askingPrice: number; // Tiền khách gửi bán / mong muốn nhận về
  expectedSellingPrice?: number; // Giá niêm yết bán ra dự kiến

  // Trạng thái
  status: ConsignmentStatus; // 'received' | 'sold' | 'paid' | 'returned'

  // Bán ra
  soldDate?: string; // YYYY-MM-DD
  actualSellingPrice?: number; // Giá bán ra thực tế
  soldNote?: string;
  buyerName?: string;

  // Trả tiền khách
  payoutAmount?: number; // Tổng tiền đã thanh toán cho khách
  payoutDate?: string; // Ngày trả gần nhất
  payoutPaymentMethodId?: string;
  payoutPaymentMethodName?: string;
  payoutNote?: string;
  payoutHistory?: ConsignmentPayout[];

  // Trả lại hàng
  returnDate?: string;
  returnNote?: string;

  note?: string; // Ghi chú chung
  creatorName?: string;
  createdAt: any;
  updatedAt?: any;
}

export type View = 'home' | 'login' | 'dashboard' | 'products' | 'sales' | 'goodsReceipt' | 'manufacturers' | 'suppliers' | 'customers' | 'warehouses' | 'shippers' | 'paymentMethods' | 'accounts' | 'setup' | 'inventoryMatrix' | 'shipmentManagement' | 'inventoryAlerts' | 'outsideStockAlerts' | 'debtManagement' | 'users' | 'quotations' | 'chinaImport' | 'productAnalytics' | 'supplierAnalytics' | 'customerAnalytics' | 'inventoryLedger' | 'priceComparison' | 'supplierPaymentHistory' | 'plannedOrders' | 'notes' | 'savings' | 'restockPredictions' | 'productInvoices' | 'productCategories' | 'backupRestore' | 'consignments' | 'slowMovingStock';
