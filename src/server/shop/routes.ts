import fs from 'node:fs';
import express, { type Request, type Response } from 'express';
import { extractAdminToken, requireFullAdminAuth } from '../admin/authRoutes.ts';
import { verifyAdminSessionToken } from '../admin/authStore.ts';
import { broadcastNotification } from '../notifications/store.ts';
import { dispatchCustomSms } from '../otp/senderConfig.ts';
import { calculatePromoPricing, getCouponsState } from '../payments/store.ts';
import { findStudentById } from '../students/authStore.ts';
import {
  type BookOrderFormat,
  type BookPaymentMethod,
  type BookPaymentStatus,
  type BookTrackingStage,
  createBookOrderRecord,
  deleteBookOrderRecord,
  deleteBookRecord,
  getBookById,
  getBookOrderById,
  getUnlockedBookIdsForUser,
  hasStudentUnlockedEbook,
  listAllBookOrders,
  listAllBooks,
  normalizeBookClassCategory,
  normalizeBookFormatMode,
  resolveBookMediaPath,
  saveBookMediaFile,
  toPublicBook,
  updateBookOrderRecord,
  upsertBookRecord,
} from './store.ts';

function sanitizeImageExt(contentType: string, rawFileName: string): string | null {
  const mime = (contentType || '').toLowerCase();
  const extFromName = (rawFileName.split('.').pop() || '').toLowerCase();
  if (mime.includes('png') || extFromName === 'png') return 'png';
  if (mime.includes('webp') || extFromName === 'webp') return 'webp';
  if (mime.includes('jpeg') || mime.includes('jpg') || extFromName === 'jpg' || extFromName === 'jpeg') {
    return 'jpg';
  }
  return null;
}

function getAssetContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export function createShopRouter() {
  const router = express.Router();

  // Public: List active books (never leaks private ebookPdfFile paths)
  router.get('/books', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const classFilter =
      typeof req.query.classCategory === 'string' && req.query.classCategory !== 'ALL'
        ? normalizeBookClassCategory(req.query.classCategory)
        : null;
    const formatFilter =
      typeof req.query.format === 'string' && req.query.format !== 'ALL'
        ? String(req.query.format).toUpperCase()
        : null;

    const books = listAllBooks()
      .filter((b) => b.active !== false)
      .filter((b) => (!classFilter ? true : b.classCategory === classFilter))
      .filter((b) => {
        if (!formatFilter) return true;
        if (formatFilter === 'EBOOK') return b.formatMode === 'EBOOK' || b.formatMode === 'BOTH';
        if (formatFilter === 'HARD_COPY') {
          return b.formatMode === 'HARD_COPY' || b.formatMode === 'BOTH';
        }
        return true;
      })
      .map(toPublicBook);

    return res.json({ books });
  });

  // Public: Serve ONLY book covers (cov_*) and free sample preview pages (prev_*) — NEVER private ebk_* PDFs
  router.get('/assets/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '').trim();
    if (!filename.startsWith('cov_') && !filename.startsWith('prev_')) {
      return res.status(403).json({ error: 'Access denied for requested asset' });
    }
    const resolved = resolveBookMediaPath(filename);
    if (!resolved) {
      return res.status(404).json({ error: 'Asset not found' });
    }
    res.setHeader('Content-Type', getAssetContentType(filename));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(resolved);
  });

  // Public: Active coupons eligible for Book Shop
  router.get('/coupons', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const state = getCouponsState();
    const coupons = state.couponsEnabled
      ? state.coupons.filter((c) => c.isActive && c.appliesTo !== 'COURSES')
      : [];
    return res.json({ couponsEnabled: state.couponsEnabled, coupons });
  });

  // Public: Validate promo code for a book order
  router.post('/validate-promo', (req: Request, res: Response) => {
    const { bookId, promoCode, format, quantity } = req.body || {};
    if (!bookId || typeof bookId !== 'string') {
      return res.status(400).json({ error: 'bookId is required' });
    }
    const book = getBookById(bookId);
    if (!book || book.active === false) {
      return res.status(404).json({ error: 'বইটি খুঁজে পাওয়া যায়নি।' });
    }

    const cleanFormat: BookOrderFormat = format === 'EBOOK' ? 'EBOOK' : 'HARD_COPY';
    const qty = cleanFormat === 'EBOOK' ? 1 : Math.max(1, Math.min(20, Number(quantity) || 1));
    const unitPrice =
      cleanFormat === 'EBOOK' && typeof book.ebookPriceBdt === 'number'
        ? book.ebookPriceBdt
        : book.priceBdt;
    const subtotal = unitPrice * qty;
    const deliveryFeeBdt = cleanFormat === 'HARD_COPY' ? book.deliveryChargeBdt || 0 : 0;

    const pricing = calculatePromoPricing(subtotal, promoCode, { bookId: book.id });
    return res.json({
      ...pricing,
      unitPriceBdt: unitPrice,
      quantity: qty,
      deliveryFeeBdt,
      totalPayableWithDelivery: pricing.payableAmount + deliveryFeeBdt,
    });
  });

  // Student: Place an order for an E-Book or Hard Copy book
  router.post('/orders', (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const userId = String(body.userId || '').trim();
      const bookId = String(body.bookId || '').trim();

      if (!userId) {
        return res.status(401).json({ error: 'বই অর্ডার করতে আগে আপনার অ্যাকাউন্টে লগইন করুন।' });
      }
      const student = findStudentById(userId);
      if (!student) {
        return res.status(401).json({ error: 'শিক্ষার্থী অ্যাকাউন্ট পাওয়া যায়নি। পুনরায় লগইন করুন।' });
      }

      const book = getBookById(bookId);
      if (!book || book.active === false) {
        return res.status(404).json({ error: 'বইটি পাওয়া যায়নি।' });
      }

      const requestedFormat: BookOrderFormat = body.format === 'EBOOK' ? 'EBOOK' : 'HARD_COPY';
      if (requestedFormat === 'EBOOK' && book.formatMode === 'HARD_COPY') {
        return res.status(400).json({ error: 'এই বইটির E-Book সংস্করণ বর্তমানে উপলব্ধ নয়।' });
      }
      if (requestedFormat === 'HARD_COPY' && book.formatMode === 'EBOOK') {
        return res.status(400).json({ error: 'এই বইটি শুধুমাত্র E-Book হিসেবে পাওয়া যাচ্ছে।' });
      }
      if (requestedFormat === 'EBOOK' && !book.ebookPdfFile) {
        return res.status(400).json({ error: 'এই বইটির E-Book PDF এখনো আপলোড করা হয়নি।' });
      }

      const quantity =
        requestedFormat === 'EBOOK' ? 1 : Math.max(1, Math.min(20, Number(body.quantity) || 1));

      if (requestedFormat === 'HARD_COPY' && book.stock <= 0) {
        return res.status(400).json({ error: 'দুঃখিত, এই বইটি বর্তমানে স্টক আউট রয়েছে।' });
      }

      const paymentMethodRaw = String(body.paymentMethod || 'BKASH')
        .trim()
        .toUpperCase();
      const allowedMethods: BookPaymentMethod[] = ['BKASH', 'NAGAD', 'ROCKET', 'COD', 'BANK'];
      const paymentMethod: BookPaymentMethod = allowedMethods.includes(
        paymentMethodRaw as BookPaymentMethod
      )
        ? (paymentMethodRaw as BookPaymentMethod)
        : 'BKASH';

      if (requestedFormat === 'EBOOK' && paymentMethod === 'COD') {
        return res.status(400).json({ error: 'E-Book অর্ডারে Cash on Delivery প্রযোজ্য নয়।' });
      }

      const studentPhone = String(body.studentPhone || student.phone || '').trim();
      if (!studentPhone) {
        return res.status(400).json({ error: 'যোগাযোগের জন্য সঠিক মোবাইল নম্বর দিন।' });
      }

      const shippingAddress = String(body.shippingAddress || student.address || '').trim();
      if (requestedFormat === 'HARD_COPY' && shippingAddress.length < 5) {
        return res.status(400).json({ error: 'ডেলিভারির সম্পূর্ণ ঠিকানা লিখুন।' });
      }

      const transactionId = String(body.transactionId || '').trim();
      const unitPriceBdt =
        requestedFormat === 'EBOOK' && typeof book.ebookPriceBdt === 'number'
          ? book.ebookPriceBdt
          : book.priceBdt;
      const subtotal = unitPriceBdt * quantity;
      const pricing = calculatePromoPricing(subtotal, body.promoCode, { bookId: book.id });
      const promoDiscountBdt = pricing.valid ? pricing.discountAmount : 0;
      const deliveryFeeBdt = requestedFormat === 'HARD_COPY' ? book.deliveryChargeBdt || 0 : 0;
      const amountBdt = Math.max(0, pricing.payableAmount + deliveryFeeBdt);

      if (amountBdt > 0 && paymentMethod !== 'COD' && transactionId.length < 4) {
        return res.status(400).json({
          error: 'পেমেন্ট সম্পন্ন করে সঠিক Transaction ID (TrxID) লিখুন।',
        });
      }

      const autoPaid = amountBdt === 0;
      const order = createBookOrderRecord({
        bookId: book.id,
        bookTitle: book.title,
        bookCoverUrl: book.coverUrl,
        userId: student.id,
        studentId: student.studentId,
        studentName: student.full_name,
        studentPhone,
        studentClass: student.studentClass,
        format: requestedFormat,
        quantity,
        unitPriceBdt,
        promoCode: pricing.valid ? pricing.code : undefined,
        promoDiscountBdt,
        deliveryFeeBdt,
        amountBdt,
        paymentMethod,
        paymentStatus: autoPaid ? 'PAID' : 'PENDING',
        transactionId: transactionId || (paymentMethod === 'COD' ? 'COD' : 'FREE'),
        senderNumber: body.senderNumber ? String(body.senderNumber).trim() : undefined,
        shippingAddress: requestedFormat === 'EBOOK' ? 'Digital E-Book Delivery' : shippingAddress,
        trackingStage: autoPaid ? 'PAYMENT_VERIFIED' : 'ORDER_PLACED',
        courierName: '',
        parcelBookingNumber: '',
        courierNote: '',
      });

      if (requestedFormat === 'HARD_COPY' && book.stock > 0) {
        upsertBookRecord({
          ...book,
          stock: Math.max(0, book.stock - quantity),
        });
      }

      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title: `বই অর্ডার গৃহীত হয়েছে: ${book.title}`,
        message:
          requestedFormat === 'EBOOK'
            ? autoPaid
              ? `আপনার E-Book "${book.title}" আনলক করা হয়েছে! Shop এর My Orders থেকে এখনই পড়তে পারবেন।`
              : `E-Book অর্ডার #${order.id.slice(-6).toUpperCase()} জমা হয়েছে (৳${amountBdt})। পেমেন্ট ভেরিফাই হওয়ার সাথে সাথে PDF আনলক হবে।`
            : `অর্ডার #${order.id.slice(-6).toUpperCase()} জমা হয়েছে (৳${amountBdt})। My Orders সেকশন থেকে পার্সেল ট্র্যাকিং দেখতে পারবেন।`,
        targetUserId: student.id,
        link: '/shop?tab=orders',
        dedupeKey: `book-order-${order.id}`,
      });

      return res.json({
        order,
        ebookUnlocked: requestedFormat === 'EBOOK' && autoPaid,
      });
    } catch (err: any) {
      console.error('[Book Order Create Error]', err);
      return res.status(500).json({ error: err?.message || 'অর্ডার সম্পন্ন করা যায়নি।' });
    }
  });

  // Student: List own book orders & tracking status
  router.get('/my-orders', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (!userId) {
      return res.json({ orders: [], unlockedBookIds: [] });
    }
    const orders = listAllBookOrders(userId);
    const unlockedBookIds = getUnlockedBookIdsForUser(userId);
    return res.json({ orders, unlockedBookIds });
  });

  // Protected E-Book PDF access: unlocks ONLY for PAID orders (or authenticated Full Admin preview)
  router.get('/books/:bookId/ebook', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const bookId = String(req.params.bookId || '').trim();
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const adminSession = verifyAdminSessionToken(extractAdminToken(req));
    const isAdmin = adminSession?.role === 'FULL_ADMIN';

    if (!isAdmin && !hasStudentUnlockedEbook(userId, bookId)) {
      return res.status(403).json({
        error: 'এই E-Book PDF টি লক করা আছে। পেমেন্ট সম্পন্ন ও অ্যাপ্রুভ হলে অটোমেটিক আনলক হয়ে যাবে।',
        locked: true,
      });
    }

    const book = getBookById(bookId);
    if (!book || !book.ebookPdfFile) {
      return res.status(404).json({ error: 'E-Book PDF ফাইল খুঁজে পাওয়া যায়নি।' });
    }

    const resolved = resolveBookMediaPath(book.ebookPdfFile);
    if (!resolved || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'E-Book PDF ফাইল সার্ভারে পাওয়া যায়নি।' });
    }

    const safeTitle = (book.title || 'ebook').replace(/[^a-zA-Z0-9._-]+/g, '_');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeTitle}.pdf"`);
    return res.sendFile(resolved);
  });

  // Admin: List all books (including inactive + ebookPdfName metadata)
  router.get('/admin/books', requireFullAdminAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ books: listAllBooks() });
  });

  // Admin: Create or update book
  router.post('/admin/books', requireFullAdminAuth, (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const title = String(body.title || '').trim();
      if (!title) {
        return res.status(400).json({ error: 'বইয়ের নাম লিখুন।' });
      }
      const saved = upsertBookRecord({
        id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined,
        title,
        subtitle: typeof body.subtitle === 'string' ? body.subtitle : undefined,
        author: typeof body.author === 'string' ? body.author : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        classCategory: body.classCategory,
        formatMode: body.formatMode,
        originalPriceBdt: body.originalPriceBdt,
        priceBdt: body.priceBdt,
        ebookPriceBdt:
          body.ebookPriceBdt !== '' && body.ebookPriceBdt !== null && body.ebookPriceBdt !== undefined
            ? Number(body.ebookPriceBdt)
            : undefined,
        deliveryChargeBdt: body.deliveryChargeBdt,
        coverUrl: typeof body.coverUrl === 'string' ? body.coverUrl : undefined,
        previewImages: Array.isArray(body.previewImages) ? body.previewImages : undefined,
        ebookPdfFile:
          typeof body.ebookPdfFile === 'string' ? body.ebookPdfFile : undefined,
        ebookPdfName:
          typeof body.ebookPdfName === 'string' ? body.ebookPdfName : undefined,
        totalPages: body.totalPages,
        stock: body.stock,
        active: typeof body.active === 'boolean' ? body.active : undefined,
        featured: typeof body.featured === 'boolean' ? body.featured : undefined,
      });
      return res.json({ saved: true, book: saved });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'বই সংরক্ষণ করা যায়নি।' });
    }
  });

  // Admin: Delete book
  router.delete('/admin/books/:bookId', requireFullAdminAuth, (req: Request, res: Response) => {
    const deleted = deleteBookRecord(String(req.params.bookId || '').trim());
    if (!deleted) {
      return res.status(404).json({ error: 'বইটি খুঁজে পাওয়া যায়নি।' });
    }
    return res.json({ deleted: true });
  });

  // Admin: Upload book cover image
  router.post(
    '/admin/upload-cover',
    requireFullAdminAuth,
    express.raw({ type: '*/*', limit: '15mb' }),
    (req: Request, res: Response) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) {
        return res.status(400).json({ error: 'ছবির ফাইল খালি রয়েছে।' });
      }
      const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'cover.jpg'));
      const ext = sanitizeImageExt(String(req.headers['content-type'] || ''), rawName);
      if (!ext) {
        return res.status(400).json({ error: 'শুধুমাত্র PNG, JPG বা WebP ছবি আপলোড করুন।' });
      }
      const filename = saveBookMediaFile('cov', ext, buf);
      return res.json({ url: `/api/shop/assets/${filename}`, filename });
    }
  );

  // Admin: Upload free sample preview page image
  router.post(
    '/admin/upload-preview',
    requireFullAdminAuth,
    express.raw({ type: '*/*', limit: '15mb' }),
    (req: Request, res: Response) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) {
        return res.status(400).json({ error: 'স্যাম্পল পেইজ ছবি খালি রয়েছে।' });
      }
      const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'sample.jpg'));
      const ext = sanitizeImageExt(String(req.headers['content-type'] || ''), rawName);
      if (!ext) {
        return res.status(400).json({ error: 'স্যাম্পল পেইজ হিসেবে PNG, JPG বা WebP ছবি দিন।' });
      }
      const filename = saveBookMediaFile('prev', ext, buf);
      return res.json({ url: `/api/shop/assets/${filename}`, filename });
    }
  );

  // Admin: Upload private E-Book PDF
  router.post(
    '/admin/upload-ebook',
    requireFullAdminAuth,
    express.raw({ type: '*/*', limit: '50mb' }),
    (req: Request, res: Response) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) {
        return res.status(400).json({ error: 'E-Book PDF ফাইল পাওয়া যায়নি।' });
      }
      const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'ebook.pdf'));
      const isPdfMagic = buf.subarray(0, 5).toString('utf8') === '%PDF-';
      if (!isPdfMagic && !rawName.toLowerCase().endsWith('.pdf')) {
        return res.status(400).json({ error: 'শুধুমাত্র বৈধ PDF (.pdf) ফাইল আপলোড করুন।' });
      }
      const filename = saveBookMediaFile('ebk', 'pdf', buf);
      return res.json({ ebookPdfFile: filename, ebookPdfName: rawName });
    }
  );

  // Admin: List all book orders
  router.get('/admin/orders', requireFullAdminAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ orders: listAllBookOrders() });
  });

  // Admin: Update book order payment status & courier parcel tracking info
  router.patch('/admin/orders/:orderId', requireFullAdminAuth, async (req: Request, res: Response) => {
    const orderId = String(req.params.orderId || '').trim();
    const prev = getBookOrderById(orderId);
    if (!prev) {
      return res.status(404).json({ error: 'অর্ডারটি পাওয়া যায়নি।' });
    }

    const body = req.body || {};
    const allowedPay: BookPaymentStatus[] = ['PENDING', 'PAID', 'FAILED', 'CANCELLED'];
    const allowedTrack: BookTrackingStage[] = [
      'ORDER_PLACED',
      'PAYMENT_VERIFIED',
      'PACKED',
      'COURIER_BOOKED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ];

    const paymentStatus = allowedPay.includes(body.paymentStatus)
      ? (body.paymentStatus as BookPaymentStatus)
      : undefined;
    const trackingStage = allowedTrack.includes(body.trackingStage)
      ? (body.trackingStage as BookTrackingStage)
      : undefined;

    const updated = updateBookOrderRecord(orderId, {
      paymentStatus,
      trackingStage,
      courierName: typeof body.courierName === 'string' ? body.courierName : undefined,
      parcelBookingNumber:
        typeof body.parcelBookingNumber === 'string' ? body.parcelBookingNumber : undefined,
      courierNote: typeof body.courierNote === 'string' ? body.courierNote : undefined,
      transactionId: typeof body.transactionId === 'string' ? body.transactionId : undefined,
    });

    if (!updated) {
      return res.status(404).json({ error: 'অর্ডার আপডেট করা যায়নি।' });
    }

    const unlockedNow =
      updated.format === 'EBOOK' &&
      updated.paymentStatus === 'PAID' &&
      prev.paymentStatus !== 'PAID';
    const parcelUpdatedNow =
      Boolean(updated.parcelBookingNumber) &&
      (updated.parcelBookingNumber !== prev.parcelBookingNumber ||
        updated.trackingStage !== prev.trackingStage);

    if (unlockedNow) {
      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title: `E-Book আনলক হয়েছে: ${updated.bookTitle}`,
        message: `আপনার পেমেন্ট ভেরিফাই হয়েছে! Shop -> My Orders থেকে "${updated.bookTitle}" PDF এখনই পড়তে ও ডাউনলোড করতে পারবেন।`,
        targetUserId: updated.userId,
        link: '/shop?tab=orders',
      });
    } else if (parcelUpdatedNow || updated.trackingStage !== prev.trackingStage) {
      const parcelMsg = updated.parcelBookingNumber
        ? `কুরিয়ার: ${updated.courierName || 'Courier'} | পার্সেল বুকিং নম্বর: ${updated.parcelBookingNumber}`
        : `অবস্থা: ${updated.trackingStage}`;
      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title: `পার্সেল আপডেট: ${updated.bookTitle}`,
        message: `${parcelMsg}${updated.courierNote ? ` · ${updated.courierNote}` : ''}`,
        targetUserId: updated.userId,
        link: '/shop?tab=orders',
      });

      if (parcelUpdatedNow && updated.studentPhone) {
        const smsMsg = `Unknown Of Physics Shop: Your book "${updated.bookTitle}" is ${
          updated.courierName ? `booked via ${updated.courierName}` : 'updated'
        }. Parcel No: ${updated.parcelBookingNumber}. Track inside My Orders.`;
        void dispatchCustomSms({
          toPhone: updated.studentPhone,
          message: smsMsg,
          portalLabel: 'Unknown Of Physics Shop',
        }).catch(() => undefined);
      }
    }

    return res.json({ saved: true, order: updated });
  });

  // Admin: Delete a book order
  router.delete('/admin/orders/:orderId', requireFullAdminAuth, (req: Request, res: Response) => {
    const deleted = deleteBookOrderRecord(String(req.params.orderId || '').trim());
    if (!deleted) {
      return res.status(404).json({ error: 'অর্ডার খুঁজে পাওয়া যায়নি।' });
    }
    return res.json({ deleted: true });
  });

  return router;
}
