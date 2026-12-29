import React, { useMemo, useState } from 'react';
import {
  X,
  Printer,
  Copy,
  Check,
  Download,
  Image as ImageIcon,
  Calendar,
  User,
  Building2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { Sale, GoodsReceipt, Customer, Supplier } from '../types';
import { formatNumber } from '../utils/formatting';

interface DebtZaloPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: (Sale | GoodsReceipt)[];
  type: 'receivables' | 'payables';
  customers?: Customer[];
  suppliers?: Supplier[];
}

interface StatementLine {
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  isCombo?: boolean;
  orderCode?: string;
}

interface DayGroup {
  dateKey: string;
  dateLabel: string;
  weekdayLabel: string;
  orderCodes: string[];
  orderCount: number;
  lines: StatementLine[];
  productSubtotal: number;
  shippingFeeAdded: number;
  discountTotal: number;
  dayTotal: number;
  dayPaid: number;
  dayRemaining: number;
  totalQty: number;
}

const WEEKDAYS_VI = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

const toDateSafe = (val: any): Date | null => {
  if (!val) return null;
  if (typeof val.toDate === 'function') {
    try {
      const d = val.toDate();
      return d instanceof Date && !isNaN(d.getTime()) ? d : null;
    } catch {
      return null;
    }
  }
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  if (typeof val.seconds === 'number') {
    const d = new Date(val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1000000));
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
};

const formatDateKey = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatDateLabel = (d: Date): string => {
  const day = String(d.getDate()).padStart(2, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const y = d.getFullYear();
  return `${day}/${m}/${y}`;
};

const escapeHtml = (str: string): string =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sanitizeFilename = (str: string): string =>
  str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Doi_Tac';

const DebtZaloPrintModal: React.FC<DebtZaloPrintModalProps> = ({
  isOpen,
  onClose,
  items,
  type,
  customers = [],
  suppliers = [],
}) => {
  const [mergeSameProduct, setMergeSameProduct] = useState(false);
  const [showPrices, setShowPrices] = useState(true);
  const [showPaidColumn, setShowPaidColumn] = useState(true);
  const [customTitle, setCustomTitle] = useState('');
  const [footerNote, setFooterNote] = useState(
    'Vui lòng kiểm tra và phản hồi lại nếu có sai sót. Cảm ơn!'
  );
  const [copiedText, setCopiedText] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [downloadedImage, setDownloadedImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isExportingImage, setIsExportingImage] = useState(false);

  const isReceivable = type === 'receivables';
  const resolvedTitle =
    customTitle.trim() || 'BẢNG TỔNG HỢP CÔNG NỢ';

  const partnerInfo = useMemo(() => {
    const uniqueNames = new Set<string>();
    let phone = '';

    for (const item of items) {
      const anyItem = item as any;
      let name = '';
      if (isReceivable) {
        const s = item as Sale;
        name = s.supplierName || s.customerName || '';
        if (!name) {
          const supp = suppliers.find((sp) => sp.id === s.supplierId || sp.id === s.customerId);
          const cust = customers.find((c) => c.id === s.customerId);
          name = supp?.name || cust?.name || 'Khách vãng lai';
        }
        if (!phone) {
          phone =
            s.customerPhone ||
            customers.find((c) => c.id === s.customerId)?.phone ||
            suppliers.find((sp) => sp.id === s.supplierId)?.phone ||
            '';
        }
      } else {
        const r = item as GoodsReceipt;
        name = r.supplierName || '';
        if (!name) {
          name = suppliers.find((sp) => sp.id === r.supplierId)?.name || 'Nhà cung cấp';
        }
        if (!phone) {
          phone = suppliers.find((sp) => sp.id === r.supplierId)?.phone || '';
        }
      }
      if (name) uniqueNames.add(name.trim());
    }

    const nameList = Array.from(uniqueNames);
    return {
      displayName:
        nameList.length === 0
          ? isReceivable
            ? 'Khách hàng'
            : 'Nhà cung cấp'
          : nameList.length === 1
          ? nameList[0]
          : `${nameList[0]} (+${nameList.length - 1} đối tác khác)`,
      partnerCount: nameList.length,
      phone,
    };
  }, [items, isReceivable, customers, suppliers]);

  const statement = useMemo(() => {
    const dayMap = new Map<string, { date: Date; orders: (Sale | GoodsReceipt)[] }>();

    for (const item of items) {
      const d = toDateSafe(item.createdAt) || new Date(0);
      const key = d.getTime() === 0 ? 'unknown' : formatDateKey(d);
      if (!dayMap.has(key)) {
        dayMap.set(key, { date: d, orders: [] });
      }
      dayMap.get(key)!.orders.push(item);
    }

    // Sort chronologically (oldest first) so the statement reads naturally date by date
    const sortedEntries = Array.from(dayMap.entries()).sort(([ka], [kb]) => {
      if (ka === 'unknown') return 1;
      if (kb === 'unknown') return -1;
      return ka.localeCompare(kb);
    });

    const days: DayGroup[] = [];
    let grandTotal = 0;
    let grandPaid = 0;
    let grandRemaining = 0;
    let grandProductSubtotal = 0;
    let grandShipping = 0;
    let grandDiscount = 0;
    let totalQty = 0;
    let hasAnyPaid = false;
    let hasAnyShipping = false;
    let hasAnyDiscount = false;

    for (const [dateKey, entry] of sortedEntries) {
      const sortedOrders = [...entry.orders].sort((a, b) => {
        const ta = toDateSafe(a.createdAt)?.getTime() || 0;
        const tb = toDateSafe(b.createdAt)?.getTime() || 0;
        return ta - tb;
      });

      const orderCodes: string[] = [];
      const rawLines: StatementLine[] = [];
      let productSubtotal = 0;
      let shippingFeeAdded = 0;
      let discountTotal = 0;
      let dayTotal = 0;
      let dayPaid = 0;
      let dayQty = 0;

      for (const order of sortedOrders) {
        const anyOrder = order as any;
        const code = (order.id || '').substring(0, 8).toUpperCase();
        orderCodes.push(code);

        const orderItems = Array.isArray(order.items) ? order.items : [];
        let orderItemsSum = 0;

        for (const it of orderItems) {
          const anyIt = it as any;
          const qty = Number(anyIt.quantity || 0);
          const unitPrice = isReceivable
            ? Number(anyIt.price ?? anyIt.importPrice ?? 0)
            : Number(anyIt.importPrice ?? anyIt.price ?? 0);
          const lineTotal = unitPrice * qty;
          orderItemsSum += lineTotal;
          dayQty += qty;

          rawLines.push({
            productName: anyIt.productName || anyIt.name || 'Sản phẩm',
            quantity: qty,
            unitPrice,
            lineTotal,
            isCombo: Boolean(anyIt.isCombo),
            orderCode: code,
          });
        }

        const disc = Number(anyOrder.discount || 0);
        const ship = isReceivable ? Number(anyOrder.shippingFee || 0) : 0;
        const ordTotal = Number(order.total ?? order.finalAmount ?? order.totalAmount ?? orderItemsSum);
        const ordPaid = Number(anyOrder.amountPaid || 0);

        // Count shipping only if it actually contributed to the order total
        const expectedWithShip = orderItemsSum - disc + ship;
        const addedShip =
          ship > 0 && Math.abs(ordTotal - expectedWithShip) < 10 ? ship : 0;

        productSubtotal += orderItemsSum;
        shippingFeeAdded += addedShip;
        discountTotal += disc;
        dayTotal += ordTotal;
        dayPaid += ordPaid;
      }

      let finalLines: StatementLine[];
      if (mergeSameProduct) {
        const merged = new Map<string, StatementLine>();
        for (const ln of rawLines) {
          const mKey = `${ln.productName.trim().toLowerCase()}__${ln.unitPrice}__${ln.isCombo ? 1 : 0}`;
          if (!merged.has(mKey)) {
            merged.set(mKey, {
              productName: ln.productName,
              quantity: ln.quantity,
              unitPrice: ln.unitPrice,
              lineTotal: ln.lineTotal,
              isCombo: ln.isCombo,
            });
          } else {
            const existing = merged.get(mKey)!;
            existing.quantity += ln.quantity;
            existing.lineTotal += ln.lineTotal;
          }
        }
        finalLines = Array.from(merged.values());
      } else {
        finalLines = rawLines;
      }

      const dayRemaining = Math.max(0, dayTotal - dayPaid);

      if (dayPaid > 0) hasAnyPaid = true;
      if (shippingFeeAdded > 0) hasAnyShipping = true;
      if (discountTotal > 0) hasAnyDiscount = true;

      grandTotal += dayTotal;
      grandPaid += dayPaid;
      grandRemaining += dayRemaining;
      grandProductSubtotal += productSubtotal;
      grandShipping += shippingFeeAdded;
      grandDiscount += discountTotal;
      totalQty += dayQty;

      days.push({
        dateKey,
        dateLabel: dateKey === 'unknown' ? 'Không rõ ngày' : formatDateLabel(entry.date),
        weekdayLabel: dateKey === 'unknown' ? '' : WEEKDAYS_VI[entry.date.getDay()],
        orderCodes,
        orderCount: sortedOrders.length,
        lines: finalLines,
        productSubtotal,
        shippingFeeAdded,
        discountTotal,
        dayTotal,
        dayPaid,
        dayRemaining,
        totalQty: dayQty,
      });
    }

    const rangeLabel =
      days.length === 0
        ? ''
        : days.length === 1
        ? `Ngày ${days[0].dateLabel}`
        : `Từ ${days[0].dateLabel} đến ${days[days.length - 1].dateLabel}`;

    return {
      days,
      orderCount: items.length,
      grandTotal,
      grandPaid,
      grandRemaining,
      grandProductSubtotal,
      grandShipping,
      grandDiscount,
      totalQty,
      hasAnyPaid,
      hasAnyShipping,
      hasAnyDiscount,
      rangeLabel,
    };
  }, [items, isReceivable, mergeSameProduct]);

  const effectiveShowPaid = showPaidColumn && statement.hasAnyPaid;

  const buildZaloText = (): string => {
    const lines: string[] = [];
    lines.push(resolvedTitle.toUpperCase());
    lines.push(
      `${isReceivable ? 'Khách hàng' : 'Nhà cung cấp'}: ${partnerInfo.displayName}`
    );
    if (partnerInfo.phone) {
      lines.push(`SĐT: ${partnerInfo.phone}`);
    }
    if (statement.rangeLabel) {
      lines.push(`Thời gian: ${statement.rangeLabel} (${statement.orderCount} đơn)`);
    }
    lines.push('------------------------');

    for (const day of statement.days) {
      const codeSuffix =
        day.orderCodes.length > 0 && !mergeSameProduct
          ? ` (${day.orderCodes.map((c) => `#${c}`).join(', ')})`
          : '';
      lines.push(`NGÀY ${day.dateLabel}${day.weekdayLabel ? ` (${day.weekdayLabel})` : ''}${codeSuffix}:`);

      for (const ln of day.lines) {
        if (showPrices) {
          lines.push(
            `- ${ln.productName}: ${ln.quantity} x ${formatNumber(ln.unitPrice)} = ${formatNumber(ln.lineTotal)}đ`
          );
        } else {
          lines.push(`- ${ln.productName}: SL ${ln.quantity}`);
        }
      }

      if (showPrices && day.shippingFeeAdded > 0) {
        lines.push(`  + Phí vận chuyển: ${formatNumber(day.shippingFeeAdded)}đ`);
      }
      if (showPrices && day.discountTotal > 0) {
        lines.push(`  - Chiết khấu: ${formatNumber(day.discountTotal)}đ`);
      }

      if (showPrices) {
        let daySumText = `  => Cộng ngày ${day.dateLabel}: ${formatNumber(day.dayTotal)}đ`;
        if (effectiveShowPaid && day.dayPaid > 0) {
          daySumText += ` (Đã trả: ${formatNumber(day.dayPaid)}đ | Còn nợ: ${formatNumber(day.dayRemaining)}đ)`;
        }
        lines.push(daySumText);
      } else {
        lines.push(`  => Tổng SL ngày ${day.dateLabel}: ${day.totalQty}`);
      }
      lines.push('');
    }

    lines.push('------------------------');
    lines.push(`TỔNG SỐ ĐƠN: ${statement.orderCount} đơn (${statement.totalQty} sản phẩm)`);
    if (statement.grandPaid > 0) {
      lines.push(`TỔNG TIỀN HÀNG: ${formatNumber(statement.grandTotal)}đ`);
      lines.push(`ĐÃ THANH TOÁN: ${formatNumber(statement.grandPaid)}đ`);
      lines.push(`TỔNG CÒN NỢ: ${formatNumber(statement.grandRemaining)}đ`);
    } else {
      lines.push(`TỔNG CỘNG: ${formatNumber(statement.grandTotal)}đ`);
    }

    if (footerNote.trim()) {
      lines.push('');
      lines.push(footerNote.trim());
    }

    return lines.join('\n');
  };

  const handleCopyZaloText = async () => {
    const text = buildZaloText();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2500);
    }
  };

  const wrapCanvasText = (
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number
  ): string[] => {
    if (!text) return [''];
    const words = text.split(/\s+/);
    const result: string[] = [];
    let current = '';

    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) result.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              result.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) result.push(current);
    return result.length ? result : [''];
  };

  const renderStatementToCanvas = (): HTMLCanvasElement => {
    const width = 920;
    const padX = 44;
    const innerW = width - padX * 2;
    const dpr = 2;

    const fontStack =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

    // Column geometry
    const colIdxW = 44;
    const colQtyW = 70;
    const colPriceW = showPrices ? 132 : 0;
    const colTotalW = showPrices ? 148 : 0;
    const colNameW = innerW - colIdxW - colQtyW - colPriceW - colTotalW;

    // Pre-measure height using scratch canvas
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d')!;

    let totalH = 44; // top padding
    totalH += 36; // title
    totalH += 24; // partner
    if (partnerInfo.phone) totalH += 22;
    totalH += 22; // date range
    totalH += 22; // divider + gap

    // Precompute wrapped rows per day
    const dayLayouts = statement.days.map((day) => {
      mCtx.font = `600 16px ${fontStack}`;
      const lineLayouts = day.lines.map((ln) => ({
        ln,
        nameLines: wrapCanvasText(mCtx, ln.productName, colNameW - 22),
      }));

      let h = 44; // day header bar
      h += 34; // table column header
      for (const ll of lineLayouts) {
        h += Math.max(36, ll.nameLines.length * 21 + 14);
      }
      if (showPrices && day.shippingFeeAdded > 0) h += 32;
      if (showPrices && day.discountTotal > 0) h += 32;
      h += 40; // day subtotal row
      h += 22; // gap after day block
      return { day, lineLayouts, height: h };
    });

    for (const dl of dayLayouts) totalH += dl.height;

    // Grand total summary box
    totalH += effectiveShowPaid ? 136 : 86;

    // Footer note
    mCtx.font = `500 15px ${fontStack}`;
    const footerLines = footerNote.trim()
      ? wrapCanvasText(mCtx, footerNote.trim(), innerW - 24)
      : [];
    if (footerLines.length > 0) {
      totalH += 20 + footerLines.length * 22;
    }

    totalH += 30 + 36; // timestamp + bottom padding

    const canvas = document.createElement('canvas');
    canvas.width = width * dpr;
    canvas.height = totalH * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, totalH);

    // Top accent bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, 10);

    let y = 46;

    // Title
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 28px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(resolvedTitle.toUpperCase(), width / 2, y);
    y += 32;

    // Partner line
    ctx.font = `700 19px ${fontStack}`;
    ctx.fillStyle = '#1e293b';
    ctx.fillText(
      `${isReceivable ? 'Khách hàng' : 'Nhà cung cấp'}: ${partnerInfo.displayName}`,
      width / 2,
      y
    );
    y += 24;

    if (partnerInfo.phone) {
      ctx.font = `500 15px ${fontStack}`;
      ctx.fillStyle = '#475569';
      ctx.fillText(`SĐT: ${partnerInfo.phone}`, width / 2, y);
      y += 22;
    }

    // Range + count
    ctx.font = `600 15px ${fontStack}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(
      `${statement.rangeLabel}  ·  ${statement.orderCount} đơn  ·  ${statement.totalQty} sản phẩm`,
      width / 2,
      y
    );
    y += 18;

    // Dashed divider
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(width - padX, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 22;

    // Day blocks
    for (const dl of dayLayouts) {
      const { day, lineLayouts } = dl;
      const blockX = padX;
      const blockY = y;
      const blockH = dl.height - 22;

      // Outer border
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(blockX, blockY, innerW, blockH);
      ctx.strokeRect(blockX, blockY, innerW, blockH);

      // Day header bar
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(blockX, blockY, innerW, 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 17px ${fontStack}`;
      ctx.textAlign = 'left';
      const dateHeading = `NGÀY ${day.dateLabel}${day.weekdayLabel ? ` (${day.weekdayLabel})` : ''}`;
      ctx.fillText(dateHeading, blockX + 16, blockY + 28);

      ctx.font = `600 14px ${fontStack}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'right';
      const rightMeta = mergeSameProduct
        ? `${day.orderCount} đơn`
        : `${day.orderCount} đơn: ${day.orderCodes.map((c) => `#${c}`).join(', ')}`;
      const truncatedMeta =
        rightMeta.length > 44 ? `${rightMeta.slice(0, 42)}…` : rightMeta;
      ctx.fillText(truncatedMeta, blockX + innerW - 16, blockY + 27);

      let cy = blockY + 44;

      // Table column headers
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(blockX + 1, cy, innerW - 2, 34);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(blockX, cy + 34);
      ctx.lineTo(blockX + innerW, cy + 34);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.font = `700 13px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.fillText('#', blockX + colIdxW / 2, cy + 22);
      ctx.textAlign = 'left';
      ctx.fillText('SẢN PHẨM', blockX + colIdxW + 10, cy + 22);
      ctx.textAlign = 'center';
      ctx.fillText('SL', blockX + colIdxW + colNameW + colQtyW / 2, cy + 22);
      if (showPrices) {
        ctx.textAlign = 'right';
        ctx.fillText(
          'ĐƠN GIÁ',
          blockX + colIdxW + colNameW + colQtyW + colPriceW - 10,
          cy + 22
        );
        ctx.fillText('THÀNH TIỀN', blockX + innerW - 14, cy + 22);
      }
      cy += 34;

      // Rows
      lineLayouts.forEach((ll, idx) => {
        const rowH = Math.max(36, ll.nameLines.length * 21 + 14);
        if (idx % 2 === 1) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(blockX + 1, cy, innerW - 2, rowH);
        }

        const midY = cy + rowH / 2 + 5;
        ctx.fillStyle = '#64748b';
        ctx.font = `600 14px ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(idx + 1), blockX + colIdxW / 2, midY);

        ctx.fillStyle = '#0f172a';
        ctx.font = `600 16px ${fontStack}`;
        ctx.textAlign = 'left';
        const textStartY = cy + (rowH - ll.nameLines.length * 21) / 2 + 16;
        ll.nameLines.forEach((txt, lineIdx) => {
          ctx.fillText(txt, blockX + colIdxW + 10, textStartY + lineIdx * 21);
        });

        ctx.fillStyle = '#0f172a';
        ctx.font = `700 16px ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.fillText(
          String(ll.ln.quantity),
          blockX + colIdxW + colNameW + colQtyW / 2,
          midY
        );

        if (showPrices) {
          ctx.textAlign = 'right';
          ctx.fillStyle = '#334155';
          ctx.font = `500 15px ${fontStack}`;
          ctx.fillText(
            `${formatNumber(ll.ln.unitPrice)}`,
            blockX + colIdxW + colNameW + colQtyW + colPriceW - 10,
            midY
          );

          ctx.fillStyle = '#0f172a';
          ctx.font = `700 15px ${fontStack}`;
          ctx.fillText(
            `${formatNumber(ll.ln.lineTotal)}`,
            blockX + innerW - 14,
            midY
          );
        }

        cy += rowH;
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(blockX, cy);
        ctx.lineTo(blockX + innerW, cy);
        ctx.stroke();
      });

      // Shipping row if added
      if (showPrices && day.shippingFeeAdded > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(blockX + 1, cy, innerW - 2, 32);
        ctx.fillStyle = '#475569';
        ctx.font = `600 14px ${fontStack}`;
        ctx.textAlign = 'right';
        ctx.fillText(
          'Phí vận chuyển:',
          blockX + innerW - colTotalW - 10,
          cy + 21
        );
        ctx.fillStyle = '#0f172a';
        ctx.fillText(
          `+${formatNumber(day.shippingFeeAdded)}`,
          blockX + innerW - 14,
          cy + 21
        );
        cy += 32;
        ctx.strokeStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(blockX, cy);
        ctx.lineTo(blockX + innerW, cy);
        ctx.stroke();
      }

      // Discount row if present
      if (showPrices && day.discountTotal > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(blockX + 1, cy, innerW - 2, 32);
        ctx.fillStyle = '#475569';
        ctx.font = `600 14px ${fontStack}`;
        ctx.textAlign = 'right';
        ctx.fillText(
          'Chiết khấu:',
          blockX + innerW - colTotalW - 10,
          cy + 21
        );
        ctx.fillStyle = '#059669';
        ctx.fillText(
          `-${formatNumber(day.discountTotal)}`,
          blockX + innerW - 14,
          cy + 21
        );
        cy += 32;
        ctx.strokeStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(blockX, cy);
        ctx.lineTo(blockX + innerW, cy);
        ctx.stroke();
      }

      // Day subtotal footer
      ctx.fillStyle = '#eff6ff';
      ctx.fillRect(blockX + 1, cy, innerW - 2, 39);
      ctx.font = `700 16px ${fontStack}`;
      ctx.fillStyle = '#1e3a8a';
      ctx.textAlign = 'left';
      ctx.fillText(
        `Cộng ngày ${day.dateLabel} (SL: ${day.totalQty})`,
        blockX + 16,
        cy + 26
      );

      ctx.textAlign = 'right';
      if (showPrices) {
        const subText =
          effectiveShowPaid && day.dayPaid > 0
            ? `${formatNumber(day.dayTotal)} đ  (Đã trả: ${formatNumber(day.dayPaid)} đ)`
            : `${formatNumber(day.dayTotal)} đ`;
        ctx.fillText(subText, blockX + innerW - 14, cy + 26);
      }

      y += dl.height;
    }

    // Grand total box
    const boxH = effectiveShowPaid ? 136 : 86;
    ctx.fillStyle = '#fef2f2';
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 2;
    ctx.fillRect(padX, y, innerW, boxH);
    ctx.strokeRect(padX, y, innerW, boxH);

    let gy = y + 32;
    if (effectiveShowPaid) {
      ctx.font = `600 17px ${fontStack}`;
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'left';
      ctx.fillText(
        `Tổng tiền (${statement.orderCount} đơn, ${statement.totalQty} sản phẩm):`,
        padX + 20,
        gy
      );
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillText(`${formatNumber(statement.grandTotal)} đ`, width - padX - 20, gy);
      gy += 30;

      ctx.font = `600 17px ${fontStack}`;
      ctx.fillStyle = '#047857';
      ctx.textAlign = 'left';
      ctx.fillText('Đã thanh toán trước:', padX + 20, gy);
      ctx.textAlign = 'right';
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillText(`-${formatNumber(statement.grandPaid)} đ`, width - padX - 20, gy);
      gy += 16;

      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padX + 20, gy);
      ctx.lineTo(width - padX - 20, gy);
      ctx.stroke();
      gy += 34;

      ctx.font = `800 22px ${fontStack}`;
      ctx.fillStyle = '#991b1b';
      ctx.textAlign = 'left';
      ctx.fillText('TỔNG CỘNG CÒN NỢ:', padX + 20, gy);
      ctx.textAlign = 'right';
      ctx.font = `900 28px ${fontStack}`;
      ctx.fillStyle = '#dc2626';
      ctx.fillText(`${formatNumber(statement.grandRemaining)} đ`, width - padX - 20, gy);
    } else {
      ctx.font = `800 21px ${fontStack}`;
      ctx.fillStyle = '#991b1b';
      ctx.textAlign = 'left';
      ctx.fillText(`TỔNG CỘNG (${statement.orderCount} đơn):`, padX + 20, y + 51);
      ctx.textAlign = 'right';
      ctx.font = `900 30px ${fontStack}`;
      ctx.fillStyle = '#dc2626';
      ctx.fillText(`${formatNumber(statement.grandTotal)} đ`, width - padX - 20, y + 53);
    }

    y += boxH + 22;

    // Footer note
    if (footerLines.length > 0) {
      ctx.font = `500 15px ${fontStack}`;
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      for (const fl of footerLines) {
        ctx.fillText(fl, width / 2, y);
        y += 22;
      }
      y += 6;
    }

    // Export timestamp
    const now = new Date();
    const tsLabel = `In lúc ${now.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    })} - ${formatDateLabel(now)}`;
    ctx.font = `500 13px ${fontStack}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText(tsLabel, width / 2, y + 10);

    return canvas;
  };

  const handleDownloadImage = () => {
    setImageError(null);
    setIsExportingImage(true);
    try {
      const canvas = renderStatementToCanvas();
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const todayStr = formatDateKey(new Date());
      link.download = `CongNo_${sanitizeFilename(partnerInfo.displayName)}_${todayStr}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setDownloadedImage(true);
      setTimeout(() => setDownloadedImage(false), 2500);
    } catch (err) {
      console.error(err);
      setImageError('Không thể tạo ảnh. Vui lòng thử lại hoặc dùng nút Sao chép gửi Zalo.');
    } finally {
      setIsExportingImage(false);
    }
  };

  const handleCopyImage = async () => {
    setImageError(null);
    setIsExportingImage(true);
    try {
      const canvas = renderStatementToCanvas();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) throw new Error('Không tạo được dữ liệu ảnh.');

      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImage(true);
        setTimeout(() => setCopiedImage(false), 2500);
      } else {
        // Fallback: download PNG automatically
        handleDownloadImage();
        setImageError('Trình duyệt không hỗ trợ sao chép ảnh trực tiếp, đã tự động tải ảnh PNG để bạn gửi Zalo.');
      }
    } catch (err) {
      console.error(err);
      handleDownloadImage();
      setImageError('Không thể chép ảnh vào bộ nhớ tạm, đã tự động tải ảnh PNG về máy để gửi Zalo.');
    } finally {
      setIsExportingImage(false);
    }
  };

  const handlePrint = () => {
    const dayRowsHtml = statement.days
      .map((day) => {
        const metaRight = mergeSameProduct
          ? `${day.orderCount} đơn`
          : `${day.orderCount} đơn: ${day.orderCodes.map((c) => `#${escapeHtml(c)}`).join(', ')}`;

        const itemsHtml = day.lines
          .map(
            (ln, idx) => `
          <tr>
            <td style="text-align:center;color:#64748b;">${idx + 1}</td>
            <td style="font-weight:600;color:#0f172a;">
              ${escapeHtml(ln.productName)}
              ${!mergeSameProduct && ln.orderCode && day.orderCount > 1 ? `<span style="color:#64748b;font-weight:500;font-size:10px;"> (#${escapeHtml(ln.orderCode)})</span>` : ''}
            </td>
            <td style="text-align:center;font-weight:700;">${ln.quantity}</td>
            ${
              showPrices
                ? `<td style="text-align:right;color:#334155;">${formatNumber(ln.unitPrice)}</td>
                   <td style="text-align:right;font-weight:700;color:#0f172a;">${formatNumber(ln.lineTotal)}</td>`
                : ''
            }
          </tr>`
          )
          .join('');

        const shipHtml =
          showPrices && day.shippingFeeAdded > 0
            ? `<tr>
                <td colspan="4" style="text-align:right;color:#475569;font-weight:600;">Phí vận chuyển:</td>
                <td style="text-align:right;font-weight:700;">+${formatNumber(day.shippingFeeAdded)}</td>
              </tr>`
            : '';

        const discHtml =
          showPrices && day.discountTotal > 0
            ? `<tr>
                <td colspan="4" style="text-align:right;color:#475569;font-weight:600;">Chiết khấu:</td>
                <td style="text-align:right;font-weight:700;color:#059669;">-${formatNumber(day.discountTotal)}</td>
              </tr>`
            : '';

        const subtotalRight = showPrices
          ? effectiveShowPaid && day.dayPaid > 0
            ? `${formatNumber(day.dayTotal)} đ <span style="font-weight:500;color:#047857;">(Đã trả: ${formatNumber(day.dayPaid)} đ)</span>`
            : `${formatNumber(day.dayTotal)} đ`
          : `SL: ${day.totalQty}`;

        return `
        <div class="day-card">
          <div class="day-header">
            <span>NGÀY ${escapeHtml(day.dateLabel)}${day.weekdayLabel ? ` (${escapeHtml(day.weekdayLabel)})` : ''}</span>
            <span class="day-meta">${metaRight}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:32px;text-align:center;">#</th>
                <th>Sản phẩm</th>
                <th style="width:52px;text-align:center;">SL</th>
                ${
                  showPrices
                    ? `<th style="width:92px;text-align:right;">Đơn giá</th>
                       <th style="width:104px;text-align:right;">Thành tiền</th>`
                    : ''
                }
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
              ${shipHtml}
              ${discHtml}
            </tbody>
          </table>
          <div class="day-footer">
            <span>Cộng ngày ${escapeHtml(day.dateLabel)} (SL: ${day.totalQty})</span>
            <span>${subtotalRight}</span>
          </div>
        </div>`;
      })
      .join('');

    const totalHtml = effectiveShowPaid
      ? `
      <div class="total-box">
        <div class="total-line">
          <span>Tổng tiền (${statement.orderCount} đơn, ${statement.totalQty} sản phẩm):</span>
          <span>${formatNumber(statement.grandTotal)} đ</span>
        </div>
        <div class="total-line paid">
          <span>Đã thanh toán trước:</span>
          <span>-${formatNumber(statement.grandPaid)} đ</span>
        </div>
        <div class="total-grand">
          <span>TỔNG CỘNG CÒN NỢ:</span>
          <span>${formatNumber(statement.grandRemaining)} đ</span>
        </div>
      </div>`
      : `
      <div class="total-box">
        <div class="total-grand" style="border-top:none;padding-top:0;margin-top:0;">
          <span>TỔNG CỘNG (${statement.orderCount} đơn, ${statement.totalQty} SP):</span>
          <span>${formatNumber(statement.grandTotal)} đ</span>
        </div>
      </div>`;

    const now = new Date();
    const tsLabel = `In lúc ${now.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    })} - ${formatDateLabel(now)}`;

    const docHtml = `<!DOCTYPE html>
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(resolvedTitle)} - ${escapeHtml(partnerInfo.displayName)}</title>
        <style>
          @page { size: A4 portrait; margin: 12mm; }
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            font-size: 11pt;
            color: #0f172a;
            margin: 0;
            padding: 0;
            background: #fff;
          }
          .header {
            text-align: center;
            border-bottom: 2px dashed #cbd5e1;
            padding-bottom: 12px;
            margin-bottom: 16px;
          }
          .title {
            font-size: 18pt;
            font-weight: 800;
            letter-spacing: 0.3px;
            margin: 0 0 6px 0;
          }
          .partner {
            font-size: 13pt;
            font-weight: 700;
            color: #1e293b;
            margin: 2px 0;
          }
          .sub {
            font-size: 10pt;
            color: #64748b;
            margin: 2px 0;
          }
          .day-card {
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            overflow: hidden;
            margin-bottom: 12px;
            page-break-inside: avoid;
          }
          .day-header {
            background: #0f172a;
            color: #fff;
            padding: 7px 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-weight: 700;
            font-size: 10.5pt;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .day-meta {
            font-size: 9pt;
            font-weight: 500;
            color: #cbd5e1;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10pt;
          }
          th {
            background: #f1f5f9;
            color: #475569;
            font-weight: 700;
            font-size: 8.5pt;
            text-transform: uppercase;
            padding: 6px 8px;
            border-bottom: 1px solid #e2e8f0;
            text-align: left;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          td {
            padding: 6px 8px;
            border-bottom: 1px solid #f1f5f9;
          }
          .day-footer {
            background: #eff6ff;
            color: #1e3a8a;
            padding: 7px 12px;
            display: flex;
            justify-content: space-between;
            font-weight: 700;
            font-size: 10pt;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .total-box {
            background: #fef2f2;
            border: 1.5px solid #fca5a5;
            border-radius: 6px;
            padding: 12px 16px;
            margin-top: 14px;
            page-break-inside: avoid;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .total-line {
            display: flex;
            justify-content: space-between;
            font-size: 10.5pt;
            font-weight: 600;
            color: #334155;
            margin-bottom: 6px;
          }
          .total-line.paid {
            color: #047857;
          }
          .total-grand {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            font-size: 14pt;
            font-weight: 800;
            color: #dc2626;
            border-top: 1px solid #fca5a5;
            padding-top: 8px;
            margin-top: 6px;
          }
          .note {
            text-align: center;
            color: #475569;
            font-size: 10pt;
            margin-top: 16px;
          }
          .ts {
            text-align: center;
            color: #94a3b8;
            font-size: 8.5pt;
            margin-top: 8px;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <h1 class="title">${escapeHtml(resolvedTitle.toUpperCase())}</h1>
          <div class="partner">${isReceivable ? 'Khách hàng' : 'Nhà cung cấp'}: ${escapeHtml(partnerInfo.displayName)}</div>
          ${partnerInfo.phone ? `<div class="sub">SĐT: ${escapeHtml(partnerInfo.phone)}</div>` : ''}
          <div class="sub">${escapeHtml(statement.rangeLabel)} · ${statement.orderCount} đơn · ${statement.totalQty} sản phẩm</div>
        </div>
        ${dayRowsHtml}
        ${totalHtml}
        ${footerNote.trim() ? `<div class="note">${escapeHtml(footerNote.trim())}</div>` : ''}
        <div class="ts">${escapeHtml(tsLabel)}</div>
      </body>
    </html>`;

    // Print via hidden iframe to avoid popup blockers / window.open
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(docHtml);
      frameDoc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1000);
      }, 250);
    } else if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  if (!isOpen || items.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 px-4 sm:px-6 py-3.5 text-white flex justify-between items-center shrink-0 border-b border-slate-800">
          <div className="min-w-0">
            <h3 className="font-bold text-sm sm:text-base uppercase tracking-tight truncate">
              Bảng đối chiếu công nợ gửi Zalo
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              {partnerInfo.displayName} · {statement.orderCount} đơn đã chọn · {statement.days.length} ngày
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0"
            title="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Display Options Toolbar */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs shrink-0">
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={mergeSameProduct}
              onChange={(e) => setMergeSameProduct(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Gộp SP trùng trong ngày
          </label>
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showPrices}
              onChange={(e) => setShowPrices(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Hiện đơn giá &amp; thành tiền
          </label>
          {statement.hasAnyPaid && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPaidColumn}
                onChange={(e) => setShowPaidColumn(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Hiện đã trả &amp; còn nợ
            </label>
          )}
        </div>

        {/* Preview Body */}
        <div className="p-3 sm:p-6 overflow-y-auto flex-1 bg-slate-100/70 space-y-4">
          {partnerInfo.partnerCount > 1 && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <p>
                Bạn đang chọn đơn của <strong>{partnerInfo.partnerCount} đối tác khác nhau</strong>. Nếu muốn gửi riêng cho từng khách, hãy chỉ tích chọn các đơn của một đối tác.
              </p>
            </div>
          )}

          {imageError && (
            <div className="flex items-start gap-2.5 rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900">
              <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <p>{imageError}</p>
            </div>
          )}

          {/* Customizable Title & Footer Note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Tiêu đề phiếu (tùy chỉnh)
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="BẢNG TỔNG HỢP CÔNG NỢ"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Lời nhắn cuối phiếu
              </label>
              <input
                type="text"
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value)}
                placeholder="VD: STK VCB 123456789..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
          </div>

          {/* Printable Paper Sheet */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="h-1.5 bg-slate-900" />
            <div className="p-4 sm:p-6 space-y-5">
              {/* Sheet Header */}
              <div className="text-center border-b-2 border-dashed border-slate-200 pb-4 space-y-1">
                <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight uppercase">
                  {resolvedTitle}
                </h2>
                <div className="inline-flex items-center justify-center gap-1.5 text-sm sm:text-base font-bold text-slate-800">
                  {isReceivable ? (
                    <User size={15} className="text-slate-500" />
                  ) : (
                    <Building2 size={15} className="text-slate-500" />
                  )}
                  <span>
                    {isReceivable ? 'Khách hàng' : 'Nhà cung cấp'}:{' '}
                    <span className="uppercase">{partnerInfo.displayName}</span>
                  </span>
                </div>
                {partnerInfo.phone && (
                  <p className="text-xs text-slate-500 font-medium">
                    SĐT: {partnerInfo.phone}
                  </p>
                )}
                <p className="text-xs text-slate-500 font-medium flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 pt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={12} className="text-slate-400" />
                    {statement.rangeLabel}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>{statement.orderCount} đơn</span>
                  <span className="text-slate-300">·</span>
                  <span>{statement.totalQty} sản phẩm</span>
                </p>
              </div>

              {/* Day-by-Day Product Groups */}
              <div className="space-y-4">
                {statement.days.map((day) => (
                  <div
                    key={day.dateKey}
                    className="border border-slate-300 rounded-lg overflow-hidden"
                  >
                    <div className="bg-slate-900 text-white px-3.5 py-2 flex flex-wrap justify-between items-center gap-1.5">
                      <span className="text-xs sm:text-sm font-bold tracking-tight">
                        NGÀY {day.dateLabel}
                        {day.weekdayLabel && (
                          <span className="font-medium text-slate-300 ml-1.5">
                            ({day.weekdayLabel})
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-slate-300">
                        {mergeSameProduct
                          ? `${day.orderCount} đơn`
                          : `${day.orderCount} đơn: ${day.orderCodes.map((c) => `#${c}`).join(', ')}`}
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600 text-[10px] font-bold uppercase border-b border-slate-200">
                            <th className="py-2 px-2 text-center w-8">#</th>
                            <th className="py-2 px-2.5">Sản phẩm</th>
                            <th className="py-2 px-2 text-center w-12">SL</th>
                            {showPrices && (
                              <>
                                <th className="py-2 px-2.5 text-right w-24">Đơn giá</th>
                                <th className="py-2 px-3 text-right w-28">Thành tiền</th>
                              </>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {day.lines.map((ln, idx) => (
                            <tr key={`${day.dateKey}-${idx}`} className="even:bg-slate-50/70">
                              <td className="py-2 px-2 text-center text-slate-400 font-medium">
                                {idx + 1}
                              </td>
                              <td className="py-2 px-2.5 font-semibold text-slate-900">
                                {ln.productName}
                                {!mergeSameProduct && ln.orderCode && day.orderCount > 1 && (
                                  <span className="ml-1 text-[10px] font-medium text-slate-400">
                                    (#{ln.orderCode})
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-center font-bold text-slate-800">
                                {ln.quantity}
                              </td>
                              {showPrices && (
                                <>
                                  <td className="py-2 px-2.5 text-right text-slate-600 font-medium tabular-nums">
                                    {formatNumber(ln.unitPrice)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-bold text-slate-900 tabular-nums">
                                    {formatNumber(ln.lineTotal)}
                                  </td>
                                </>
                              )}
                            </tr>
                          ))}
                          {showPrices && day.shippingFeeAdded > 0 && (
                            <tr>
                              <td colSpan={4} className="py-1.5 px-2.5 text-right text-slate-500 font-semibold">
                                Phí vận chuyển:
                              </td>
                              <td className="py-1.5 px-3 text-right font-bold text-slate-800 tabular-nums">
                                +{formatNumber(day.shippingFeeAdded)}
                              </td>
                            </tr>
                          )}
                          {showPrices && day.discountTotal > 0 && (
                            <tr>
                              <td colSpan={4} className="py-1.5 px-2.5 text-right text-slate-500 font-semibold">
                                Chiết khấu:
                              </td>
                              <td className="py-1.5 px-3 text-right font-bold text-emerald-700 tabular-nums">
                                -{formatNumber(day.discountTotal)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-blue-50 px-3.5 py-2 border-t border-blue-100 flex flex-wrap justify-between items-center gap-2 text-xs font-bold text-blue-900">
                      <span>
                        Cộng ngày {day.dateLabel} (SL: {day.totalQty})
                      </span>
                      {showPrices && (
                        <span className="tabular-nums">
                          {formatNumber(day.dayTotal)} ₫
                          {effectiveShowPaid && day.dayPaid > 0 && (
                            <span className="ml-2 font-semibold text-emerald-700">
                              (Đã trả: {formatNumber(day.dayPaid)} ₫)
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Grand Total Box */}
              <div className="bg-red-50 border-2 border-red-200 rounded-xl p-4 space-y-1.5">
                {effectiveShowPaid ? (
                  <>
                    <div className="flex justify-between items-center text-xs sm:text-sm font-semibold text-slate-700">
                      <span>
                        Tổng tiền ({statement.orderCount} đơn, {statement.totalQty} sản phẩm):
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatNumber(statement.grandTotal)} ₫
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs sm:text-sm font-semibold text-emerald-700">
                      <span>Đã thanh toán trước:</span>
                      <span className="font-bold tabular-nums">
                        -{formatNumber(statement.grandPaid)} ₫
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline pt-2 mt-1 border-t border-red-200">
                      <span className="text-sm sm:text-base font-black text-red-900 uppercase">
                        Tổng cộng còn nợ:
                      </span>
                      <span className="text-xl sm:text-2xl font-black text-red-600 tabular-nums">
                        {formatNumber(statement.grandRemaining)} ₫
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between items-baseline">
                    <span className="text-sm sm:text-base font-black text-red-900 uppercase">
                      Tổng cộng ({statement.orderCount} đơn):
                    </span>
                    <span className="text-xl sm:text-2xl font-black text-red-600 tabular-nums">
                      {formatNumber(statement.grandTotal)} ₫
                    </span>
                  </div>
                )}
              </div>

              {footerNote.trim() && (
                <p className="text-center text-xs text-slate-600 font-medium">
                  {footerNote.trim()}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-white border-t border-slate-200 px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={handleCopyZaloText}
              className={`flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                copiedText
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
              }`}
              title="Sao chép văn bản gọn đẹp để dán gửi Zalo"
            >
              {copiedText ? <Check size={15} /> : <Copy size={15} />}
              <span>{copiedText ? 'Đã chép Zalo' : 'Chép tin Zalo'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyImage}
              disabled={isExportingImage}
              className={`flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition cursor-pointer disabled:opacity-50 ${
                copiedImage
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-800'
              }`}
              title="Sao chép ảnh bảng công nợ để dán trực tiếp (Ctrl+V) vào Zalo"
            >
              {copiedImage ? <Check size={15} /> : <ImageIcon size={15} />}
              <span>{copiedImage ? 'Đã chép ảnh' : 'Chép ảnh'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadImage}
              disabled={isExportingImage}
              className={`flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition cursor-pointer disabled:opacity-50 ${
                downloadedImage
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
              }`}
              title="Tải ảnh PNG bảng công nợ để gửi qua Zalo"
            >
              {downloadedImage ? <Check size={15} /> : <Download size={15} />}
              <span>{downloadedImage ? 'Đã tải PNG' : 'Tải ảnh'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs transition cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md active:scale-98 transition flex items-center justify-center gap-1.5 uppercase cursor-pointer"
            >
              <Printer size={15} />
              <span>In phiếu</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DebtZaloPrintModal;
