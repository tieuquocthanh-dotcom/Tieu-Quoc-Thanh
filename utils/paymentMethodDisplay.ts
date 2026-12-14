import { PaymentMethod, Sale } from '../types';

const IGNORED_NAMES = new Set(['', 'n/a', 'null', 'undefined']);

const extractMethodFromNote = (note?: string): string | null => {
  if (!note) return null;
  const match = note.match(/(?:qua|từ|vào tài khoản|vào)\s+([^()_—\-\n]+)/i);
  if (match && match[1]) {
    const extracted = match[1].trim();
    if (extracted && !IGNORED_NAMES.has(extracted.toLowerCase())) {
      return extracted;
    }
  }
  return null;
};

export const resolvePaymentMethodNameById = (
  methodId?: string | null,
  paymentMethods: PaymentMethod[] = []
): string | null => {
  if (!methodId) return null;
  if (methodId === 'offset') return 'Khấu trừ công nợ';
  const found = paymentMethods.find((m) => m.id === methodId);
  return found?.name || null;
};

export const resolveHistoryEntryMethodName = (
  entry: any,
  paymentMethods: PaymentMethod[] = []
): string | null => {
  if (!entry) return null;

  const liveName = resolvePaymentMethodNameById(entry.paymentMethodId, paymentMethods);
  if (liveName) return liveName;

  const rawName = typeof entry.paymentMethodName === 'string' ? entry.paymentMethodName.trim() : '';
  if (rawName && !IGNORED_NAMES.has(rawName.toLowerCase())) {
    if (rawName.toLowerCase() === 'tiền mặt') {
      const fromNote = extractMethodFromNote(entry.note);
      if (fromNote && fromNote.toLowerCase() !== 'tiền mặt') {
        return fromNote;
      }
    }
    return rawName;
  }

  return extractMethodFromNote(entry.note);
};

export const getSalePaymentMethodDisplay = (
  sale: Partial<Sale> | null | undefined,
  paymentMethods: PaymentMethod[] = [],
  debtFallback: string = 'Ghi nợ'
): string => {
  if (!sale) return debtFallback;

  // 1. Ưu tiên lấy từ lịch sử thanh toán thực tế (paymentHistory) vì các đợt trả nợ sau được lưu tại đây
  if (Array.isArray(sale.paymentHistory) && sale.paymentHistory.length > 0) {
    const names: string[] = [];
    for (const entry of sale.paymentHistory) {
      const resolved = resolveHistoryEntryMethodName(entry, paymentMethods);
      if (resolved && !names.some((n) => n.toLowerCase() === resolved.toLowerCase())) {
        names.push(resolved);
      }
    }
    if (names.length > 0) {
      return names.join(' + ');
    }
  }

  // 2. Nếu có paymentMethodId trên đơn hàng -> tra cứu tên tài khoản hiện hành trong danh sách paymentMethods
  const liveTopLevelName = resolvePaymentMethodNameById(sale.paymentMethodId, paymentMethods);
  if (liveTopLevelName) {
    return liveTopLevelName;
  }

  // 3. Nếu có paymentMethodName hợp lệ được lưu sẵn trên đơn hàng
  const rawTopLevelName = typeof sale.paymentMethodName === 'string' ? sale.paymentMethodName.trim() : '';
  if (rawTopLevelName && !IGNORED_NAMES.has(rawTopLevelName.toLowerCase())) {
    return rawTopLevelName;
  }

  // 4. Đơn chưa thanh toán (còn nợ, amountPaid = 0)
  const paid = Number(sale.amountPaid || 0);
  if (paid <= 0 || sale.status === 'debt' || sale.paymentStatus === 'debt') {
    return debtFallback;
  }

  return 'Tiền mặt';
};

export const doesSaleMatchPaymentMethod = (
  sale: Partial<Sale> | null | undefined,
  targetMethodId: string,
  paymentMethods: PaymentMethod[] = []
): boolean => {
  if (!sale || !targetMethodId || targetMethodId === 'all') return true;
  if (sale.paymentMethodId === targetMethodId) return true;
  if (
    Array.isArray(sale.paymentHistory) &&
    sale.paymentHistory.some((entry) => entry.paymentMethodId === targetMethodId)
  ) {
    return true;
  }
  const targetMethod = paymentMethods.find((m) => m.id === targetMethodId);
  if (targetMethod?.name) {
    const resolvedDisplay = getSalePaymentMethodDisplay(sale, paymentMethods, '');
    if (
      resolvedDisplay
        .split('+')
        .map((part) => part.trim().toLowerCase())
        .includes(targetMethod.name.trim().toLowerCase())
    ) {
      return true;
    }
  }
  return false;
};

export const mergePaymentMethodNames = (
  existingName?: string | null,
  newName?: string | null
): string | null => {
  const cleanNew = typeof newName === 'string' ? newName.trim() : '';
  const cleanExisting = typeof existingName === 'string' ? existingName.trim() : '';
  if (!cleanNew || IGNORED_NAMES.has(cleanNew.toLowerCase())) {
    return cleanExisting && !IGNORED_NAMES.has(cleanExisting.toLowerCase()) ? cleanExisting : null;
  }
  if (!cleanExisting || IGNORED_NAMES.has(cleanExisting.toLowerCase())) {
    return cleanNew;
  }
  const existingParts = cleanExisting.split('+').map((p) => p.trim()).filter(Boolean);
  if (existingParts.some((p) => p.toLowerCase() === cleanNew.toLowerCase())) {
    return cleanExisting;
  }
  return [...existingParts, cleanNew].join(' + ');
};
