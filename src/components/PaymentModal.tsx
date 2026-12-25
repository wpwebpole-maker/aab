import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Gift,
  Lock,
  RotateCcw,
  Smartphone,
  X,
} from 'lucide-react';
import { ConvertedBundleResult, formatBytes } from '../lib/aabConverter';

type PaymentMethod = 'upi' | 'card' | 'netbanking';

export const FREE_ZIP_QUOTA = 2;
export const PRICE_PER_ZIP_INR = 100;

interface PaymentModalProps {
  isOpen: boolean;
  result: ConvertedBundleResult | null;
  freeDownloadsRemaining: number;
  onClose: () => void;
  onPaymentSuccess: (info: {
    receiptId: string;
    methodLabel: string;
    amountLabel: string;
    wasFreeCredit: boolean;
  }) => void;
  onResetFreeCredits: () => void;
}

const DEMO_BANKS = [
  'State Bank of India (Demo)',
  'HDFC Bank (Demo)',
  'ICICI Bank (Demo)',
  'Axis Bank (Demo)',
  'Kotak Mahindra Bank (Demo)',
];

const DEMO_UPI_APPS = ['Google Pay', 'PhonePe', 'Paytm', 'BHIM UPI'];

export function PaymentModal({
  isOpen,
  result,
  freeDownloadsRemaining,
  onClose,
  onPaymentSuccess,
  onResetFreeCredits,
}: PaymentModalProps) {
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [upiId, setUpiId] = useState('demo@upi');
  const [selectedUpiApp, setSelectedUpiApp] = useState('Google Pay');
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [cardExpiry, setCardExpiry] = useState('12/29');
  const [cardCvc, setCardCvc] = useState('424');
  const [cardHolder, setCardHolder] = useState('Demo Developer');
  const [selectedBank, setSelectedBank] = useState(DEMO_BANKS[0]);

  const [formError, setFormError] = useState<string | null>(null);
  const [paymentStage, setPaymentStage] = useState<'form' | 'processing' | 'success'>('form');
  const [receiptId, setReceiptId] = useState<string>('');
  const [completedAsFree, setCompletedAsFree] = useState(false);

  const isFreeEligible = freeDownloadsRemaining > 0;
  const freeCreditOrdinal = FREE_ZIP_QUOTA - freeDownloadsRemaining + 1;

  useEffect(() => {
    if (isOpen) {
      setPaymentStage('form');
      setFormError(null);
      setReceiptId('');
      setCompletedAsFree(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && paymentStage !== 'processing') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, paymentStage, onClose]);

  if (!isOpen || !result) return null;

  const getMethodLabel = () => {
    if (method === 'upi') return `UPI (${selectedUpiApp})`;
    if (method === 'card') {
      return `Card ending ${cardNumber.replace(/\s+/g, '').slice(-4) || '4242'}`;
    }
    return selectedBank.replace(' (Demo)', '');
  };

  const handleClaimFreeDownload = () => {
    setFormError(null);
    setPaymentStage('processing');

    const generatedReceipt = `WP-FREE-${Date.now().toString(36).toUpperCase().slice(-5)}`;

    window.setTimeout(() => {
      setReceiptId(generatedReceipt);
      setCompletedAsFree(true);
      setPaymentStage('success');
      onPaymentSuccess({
        receiptId: generatedReceipt,
        methodLabel: `New User Free Pass (${freeCreditOrdinal} of ${FREE_ZIP_QUOTA})`,
        amountLabel: '₹0 (Free)',
        wasFreeCredit: true,
      });
    }, 650);
  };

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (method === 'upi' && !upiId.trim().includes('@')) {
      setFormError('Please enter a valid demo UPI ID (for example: demo@upi).');
      return;
    }

    if (method === 'card') {
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length < 12) {
        setFormError('Please enter a valid demo card number.');
        return;
      }
      if (!cardExpiry.trim() || !cardCvc.trim()) {
        setFormError('Please enter demo expiry date and CVC.');
        return;
      }
    }

    setPaymentStage('processing');

    const generatedReceipt = `WP-${Date.now().toString(36).toUpperCase().slice(-6)}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    window.setTimeout(() => {
      setReceiptId(generatedReceipt);
      setCompletedAsFree(false);
      setPaymentStage('success');
      onPaymentSuccess({
        receiptId: generatedReceipt,
        methodLabel: getMethodLabel(),
        amountLabel: `₹${PRICE_PER_ZIP_INR}`,
        wasFreeCredit: false,
      });
    }, 900);
  };

  const triggerManualDownload = () => {
    const a = document.createElement('a');
    a.href = result.downloadUrl;
    a.download = result.outputFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-payment-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/65 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && paymentStage !== 'processing') {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[540px] bg-white rounded-2xl border border-slate-200 shadow-[0_32px_80px_-20px_rgba(11,18,32,0.45)] overflow-hidden">
        {/* Signature WPWebpole gradient accent bar */}
        <div className="h-1 w-full wp-gradient" />

        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/wpwebpole-full-logo.png"
              alt="WPWebpole"
              referrerPolicy="no-referrer"
              className="h-5 sm:h-6 w-auto object-contain shrink-0"
            />
            <span aria-hidden="true" className="text-slate-300">
              /
            </span>
            <h3 id="demo-payment-title" className="text-sm sm:text-base font-bold text-slate-950 truncate">
              {isFreeEligible ? 'Free Download Checkout' : 'Demo Payment Checkout'}
            </h3>
          </div>

          <button
            type="button"
            disabled={paymentStage === 'processing'}
            onClick={onClose}
            aria-label="Close checkout window"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Order Summary Strip */}
        <div className="px-6 py-4 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-medium text-slate-500">
              1 ZIP → AAB Conversion · ₹{PRICE_PER_ZIP_INR} per ZIP file
            </div>
            <div className="font-mono text-sm font-semibold text-slate-900 truncate">
              {result.outputFileName}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {result.config.packageName} · {formatBytes(result.outputSize)}
            </div>
          </div>

          <div className="text-right shrink-0">
            {isFreeEligible && paymentStage === 'form' ? (
              <div className="flex items-baseline gap-2 justify-end">
                <span className="text-sm font-mono text-slate-400 line-through tabular-nums">
                  ₹{PRICE_PER_ZIP_INR}
                </span>
                <span className="text-2xl font-extrabold text-[#00A896] tabular-nums">₹0</span>
              </div>
            ) : (
              <div className="text-2xl font-extrabold text-slate-950 tabular-nums">
                {completedAsFree ? '₹0' : `₹${PRICE_PER_ZIP_INR}`}
              </div>
            )}
            <div className="text-[11px] font-medium text-slate-500 tabular-nums">
              {isFreeEligible && paymentStage === 'form'
                ? `${freeDownloadsRemaining} of ${FREE_ZIP_QUOTA} free left`
                : 'Standard rate'}
            </div>
          </div>
        </div>

        {/* FORM STATE — FREE NEW USER CREDIT FLOW (FIRST 2 ZIP FILES FREE) */}
        {paymentStage === 'form' && isFreeEligible && (
          <div className="p-6 space-y-5">
            <div className="rounded-xl bg-[#F0FDFA] border border-[#99F6E4] p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#00A896] text-white flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-slate-950">
                  New User Offer Applied — Free Download {freeCreditOrdinal} of {FREE_ZIP_QUOTA}
                </div>
                <p className="text-xs leading-relaxed text-slate-700">
                  Every new user gets <strong>2 ZIP file conversions completely free</strong>. After
                  your 2 free downloads are used, each additional ZIP file costs{' '}
                  <strong>₹{PRICE_PER_ZIP_INR}</strong>.
                </p>
              </div>
            </div>

            <div className="border-t border-b border-slate-200 py-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Standard ZIP to AAB Fee (1 file)</span>
                <span className="font-mono text-slate-900 tabular-nums">₹{PRICE_PER_ZIP_INR}</span>
              </div>
              <div className="flex justify-between text-[#0D9488] font-medium">
                <span>New User Free Pass ({freeCreditOrdinal} / {FREE_ZIP_QUOTA})</span>
                <span className="font-mono tabular-nums">−₹{PRICE_PER_ZIP_INR}</span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex justify-between text-sm font-bold text-slate-950">
                <span>Total Payable Now</span>
                <span className="font-mono tabular-nums">₹0</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleClaimFreeDownload}
                className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-xl shadow-[0_10px_24px_-10px_rgba(0,82,255,0.45)] transition-all cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Claim Free Download ({freeCreditOrdinal}/{FREE_ZIP_QUOTA})</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-4 py-3 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* FORM STATE — PAID ₹100 DEMO PAYMENT FLOW (AFTER 2 FREE ZIPS USED) */}
        {paymentStage === 'form' && !isFreeEligible && (
          <form onSubmit={handlePaySubmit} className="p-6 space-y-5">
            {/* Demo Mode Notice */}
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-100 text-xs text-slate-700 leading-relaxed flex items-start gap-2.5">
              <Lock className="w-3.5 h-3.5 text-[#0052FF] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span>
                  <strong>Demo Payment (₹{PRICE_PER_ZIP_INR} / ZIP):</strong> You have used both
                  free new-user downloads. Complete this demo payment (no real money charged) to
                  download your <code className="font-mono">.aab</code> file.
                </span>
              </div>
            </div>

            {/* Payment Method Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMethod('upi');
                  setFormError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  method === 'upi'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>UPI</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMethod('card');
                  setFormError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  method === 'card'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Card</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMethod('netbanking');
                  setFormError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  method === 'netbanking'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Net Banking</span>
              </button>
            </div>

            {/* Method-Specific Fields */}
            {method === 'upi' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-2">
                    Select Demo UPI App
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DEMO_UPI_APPS.map((app) => (
                      <button
                        key={app}
                        type="button"
                        onClick={() => setSelectedUpiApp(app)}
                        className={`py-2 px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                          selectedUpiApp === app
                            ? 'border-[#0052FF] bg-[#0052FF]/5 text-[#0052FF]'
                            : 'border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {app}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="demo-upi-id"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Demo UPI ID
                  </label>
                  <input
                    id="demo-upi-id"
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="demo@upi"
                    className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                  />
                </div>
              </div>
            )}

            {method === 'card' && (
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="demo-card-holder"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Cardholder Name (Demo)
                  </label>
                  <input
                    id="demo-card-holder"
                    type="text"
                    value={cardHolder}
                    onChange={(e) => setCardHolder(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="demo-card-num"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Test Card Number
                  </label>
                  <input
                    id="demo-card-num"
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="demo-card-exp"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Expiry
                    </label>
                    <input
                      id="demo-card-exp"
                      type="text"
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="demo-card-cvc"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      CVC
                    </label>
                    <input
                      id="demo-card-cvc"
                      type="text"
                      value={cardCvc}
                      onChange={(e) => setCardCvc(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                    />
                  </div>
                </div>
              </div>
            )}

            {method === 'netbanking' && (
              <div>
                <label
                  htmlFor="demo-bank-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Select Bank (Demo)
                </label>
                <select
                  id="demo-bank-select"
                  value={selectedBank}
                  onChange={(e) => setSelectedBank(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                >
                  {DEMO_BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5"
              >
                {formError}
              </div>
            )}

            {/* Submit Actions */}
            <div className="pt-1 flex flex-col sm:flex-row items-center gap-3">
              <button
                type="submit"
                className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-xl shadow-[0_10px_24px_-10px_rgba(0,82,255,0.45)] transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Pay ₹{PRICE_PER_ZIP_INR} (Demo) &amp; Download .AAB</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-4 py-3 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
              <span>Testing demo flow?</span>
              <button
                type="button"
                onClick={onResetFreeCredits}
                className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-[#0052FF] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset 2 Free Demo Credits</span>
              </button>
            </div>
          </form>
        )}

        {/* Processing State */}
        {paymentStage === 'processing' && (
          <div className="px-6 py-12 text-center space-y-4">
            <div className="w-10 h-10 mx-auto rounded-full border-2 border-slate-200 border-t-[#0052FF] animate-spin" />
            <div className="space-y-1">
              <div className="text-base font-semibold text-slate-950">
                {isFreeEligible ? 'Applying free download pass...' : 'Confirming ₹100 demo payment...'}
              </div>
              <p className="text-sm text-slate-500">
                {isFreeEligible
                  ? `Using free credit ${freeCreditOrdinal} of ${FREE_ZIP_QUOTA}`
                  : `Processing ₹${PRICE_PER_ZIP_INR} via ${getMethodLabel()}`}
              </p>
            </div>
          </div>
        )}

        {/* Success State */}
        {paymentStage === 'success' && (
          <div className="p-6 space-y-6">
            <div className="text-center space-y-2 pt-2">
              <div className="w-12 h-12 mx-auto rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center text-[#00A896]">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h4 className="text-lg font-bold text-slate-950">
                {completedAsFree
                  ? 'Free Download Unlocked'
                  : 'Demo Payment Approved — Download Started'}
              </h4>
              <p className="text-sm text-slate-600">
                Your Android App Bundle{' '}
                <span className="font-mono text-slate-900">{result.outputFileName}</span> is
                downloading now.
              </p>
            </div>

            <div className="border-t border-b border-slate-200 py-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Receipt ID</span>
                <span className="font-mono font-medium text-slate-900">{receiptId}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Amount</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {completedAsFree ? '₹0 (New User Free Pass)' : `₹${PRICE_PER_ZIP_INR} (Demo)`}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Remaining Free Downloads</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {freeDownloadsRemaining} of {FREE_ZIP_QUOTA}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-3">
              <button
                type="button"
                onClick={triggerManualDownload}
                className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white wp-gradient wp-gradient-hover rounded-xl transition-all cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Download Again</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
