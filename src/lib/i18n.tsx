import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export type Language = "id" | "en";

const translations = {
  id: {
    // 404 & Error (__root.tsx)
    pageNotFound: "Halaman tidak ditemukan",
    pageNotFoundDesc: "Halaman yang kamu cari tidak ada atau sudah dipindahkan.",
    goHome: "Kembali ke Beranda",
    pageDidntLoad: "Halaman gagal dimuat",
    somethingWentWrong:
      "Terjadi kesalahan di sistem kami. Coba muat ulang atau kembali ke beranda.",
    tryAgain: "Coba lagi",

    // Overview / Dashboard (app.index.tsx)
    backToHub: "Kembali ke Menu Cepat",
    fillData: "Isi Data",
    greetingTitle: "Lebih terarah,",
    greetingDesc: "Keuanganmu dalam satu tampilan. Lebih tenang, tanpa tebak-tebakan.",
    addEntry: "Tambah transaksi",
    moneyOverview: "RINGKASAN KEUANGANMU",
    dashboardPeriod: "Periode dashboard",
    from: "Dari",
    through: "Sampai",
    checkDateRange: "Periksa rentang tanggal",
    checkDateRangeMsg: "Pilih tanggal mulai dan selesai maksimal hari ini (WIB).",
    emptyAccountsTitle: "Uangmu butuh tempat penyimpanan",
    emptyAccountsDesc:
      "Tambahkan rekening bank, e-wallet, atau kas tunai. Saldo awalmu akan memulai catatan keuanganmu.",
    addAnAccount: "Tambah akun",
    updatingFigures: "Memperbarui data…",
    totalWealth: "Total kekayaan",
    acrossAccounts: "Dari {count} akun, termasuk saldo yang diarsipkan.",
    asOf: "Per",
    jakarta: "Jakarta",
    oneView: "Satu tampilan. Gambaran utuh keuanganmu.",
    thisPeriod: "PERIODE INI",
    moneyChangedBy: "Perubahan uangmu sebesar",
    fromIncomeCosts: "Dari pemasukan & biaya",
    openingBalancesAdded: "Saldo awal ditambahkan",
    balanceCorrections: "Koreksi saldo",
    income: "Pemasukan",
    incomeHint: "Uang yang kamu terima",
    spending: "Pengeluaran",
    spendingHint: "Pembelian, di luar biaya admin",
    interest: "Bunga",
    interestHint: "Bunga yang kamu catat",
    fees: "Biaya Admin",
    feesHint: "Semua potongan biaya tercatat",
    everydayPicture: "GAMBARAN HARIAN",
    spendingRhythm: "Ritme pengeluaran",
    byDay: "Per hari",
    noSpendingPeriod: "Belum ada pengeluaran tercatat di periode ini.",
    purchasesOnlyNote: "Hanya pembelian. Biaya admin dan transfer ditampilkan terpisah.",
    whereItWent: "ALOKASI PENGELUARAN",
    spendingMix: "Komposisi pengeluaran",
    categoriesAppearNote: "Kategori akan muncul setelah pengeluaran pertamamu.",
    yourAccounts: "Akun kamu",
    manageAccounts: "Kelola akun",
    recentActivity: "Aktivitas terbaru",
    viewAll: "Lihat semua",
    activityUnavailable: "Aktivitas tidak tersedia",
    startMoneyStory: "Mulai catatan keuanganmu",
    startMoneyStoryDesc: "Catatan pertamamu adalah langkah kecil menuju keuangan yang lebih jelas.",
    addAnEntry: "Tambah transaksi",
    moneyInBalance: "Keseimbangan saldo",
    independentBalancesDesc: "Saldo akun independen, dicocokkan dengan catatan aktivitasmu.",
    periodStartingMoney: "Uang awal periode",
    incomePlusInterest: "Pemasukan + bunga",
    spendingPlusFees: "Pengeluaran + biaya",
    periodEndingMoney: "Uang akhir periode",
    figuresDisagreePrefix: "Terdapat selisih sebesar",
    figuresDisagreeSuffix: ". Muat ulang halaman, lalu hubungi bantuan jika selisih tetap ada.",
    balancesAgree: "Saldo akun dan catatan arus kas sudah sesuai.",
    movedBetweenAccounts:
      "berpindah antar akunmu. Hanya biaya transfer yang mengurangi total kekayaanmu.",
    interestFeesCashMovements: "Bunga, biaya admin & mutasi kas tunai",
    bankAdminFees: "Biaya bank / admin",
    transactionFees: "Biaya transaksi",
    transferFees: "Biaya transfer",
    bankToCash: "Bank atau e-wallet → tunai",
    cashToBank: "Tunai → bank atau e-wallet",
    interestByAccount: "Bunga per akun",
    noInterestPeriod: "Tidak ada bunga tercatat di periode ini.",
    cashMovementsNote:
      "Mutasi tunai adalah transfer internal, tidak dihitung sebagai pemasukan atau pengeluaran.",
    chartHiddenPrivacy: "Grafik disembunyikan demi privasi layar",

    // Label Periode Dropdown
    "this-month": "Bulan ini",
    "last-month": "Bulan lalu",
    "last-30": "30 hari terakhir",
    "this-year": "Tahun ini",
    "all-time": "Semua waktu",
    custom: "Rentang khusus",

    // Entry dialog — quick actions
    atmWithdrawal: "Tarik Tunai",
    atmWithdrawalHint: "Ambil tunai dari ATM",
    ewalletTopup: "Top-up E-wallet",
    ewalletTopupHint: "Isi saldo dompet digital",

    // Entry dialog — transfer fee presets
    feePresetFree: "Gratis",
    feePresetBiFast: "BI-FAST",
    feePresetOnline: "Online",
    feePresetOther: "Lainnya",

    // Entry dialog — interest tax
    interestTaxLabel: "Pajak bunga (PPh)",
    interestTaxPct: "20%",
    netReceived: "Diterima bersih",

    // Entry dialog — double-fee warning
    doubleFeeWarning: "Transfer berbiaya sudah ada di tanggal ini — cek jangan sampai dobel.",

    // Account dialog — fee schedule section
    adminFeeSchedule: "Admin bulanan",
    adminFeeAmount: "Nominal admin",
    adminFeeDay: "Tanggal potong (1–31)",
    adminFeeWaiveLabel: "Bebas admin jika saldo ≥",
    adminFeeWaiveHint:
      "Saldo sehari sebelum tanggal potong digunakan untuk pengecekan. Kamu selalu bisa klik 'Bulan ini gratis' bila ternyata tidak dipotong bank.",
    adminFeeLabel: "Nama biaya",
    startThisMonth: "Mulai potong bulan ini",
    startThisMonthHint:
      "Tanggal potong sudah lewat bulan ini. Centang agar tetap dipotong bulan ini.",
    adminFeeNone: "Belum ada jadwal admin",

    // App notifications — fee posting
    feePostedTitle: "Admin tercatat",
    feeNeedsAttentionTitle: "Saldo kurang",
    skipThisMonth: "Bulan ini gratis",

    // Dashboard — fee breakdown
    interestTaxDash: "Pajak bunga",
    feeKindBiFast: "Biaya BI-FAST",
    feeKindOnline: "Biaya transfer online",
    feeKindAtm: "Biaya ATM/tarik tunai",
    feeKindTopup: "Biaya top-up e-wallet",
    feeKindOther: "Biaya transfer lainnya",
  },
  en: {
    // 404 & Error (__root.tsx)
    pageNotFound: "Page not found",
    pageNotFoundDesc: "The page you're looking for doesn't exist or has been moved.",
    goHome: "Go home",
    pageDidntLoad: "This page didn't load",
    somethingWentWrong:
      "Something went wrong on our end. You can try refreshing or head back home.",
    tryAgain: "Try again",

    // Overview / Dashboard (app.index.tsx)
    backToHub: "Back to Quick Hub",
    fillData: "Add Data",
    greetingTitle: "A little clearer,",
    greetingDesc: "Your money at a glance. More calm, less guesswork.",
    addEntry: "Add entry",
    moneyOverview: "YOUR MONEY OVERVIEW",
    dashboardPeriod: "Dashboard period",
    from: "From",
    through: "Through",
    checkDateRange: "Check your date range",
    checkDateRangeMsg: "Choose a start and end date through today, in Jakarta time.",
    emptyAccountsTitle: "Your money deserves a home",
    emptyAccountsDesc:
      "Add a bank, e-wallet or cash account. Your opening balance will start your money story.",
    addAnAccount: "Add an account",
    updatingFigures: "Updating your figures…",
    totalWealth: "Total wealth",
    acrossAccounts: "Across {count} accounts, including archived balances.",
    asOf: "As of",
    jakarta: "Jakarta",
    oneView: "One view. Your whole picture.",
    thisPeriod: "THIS PERIOD",
    moneyChangedBy: "Your money changed by",
    fromIncomeCosts: "From income & costs",
    openingBalancesAdded: "Opening balances added",
    balanceCorrections: "Balance corrections",
    income: "Income",
    incomeHint: "Money you received",
    spending: "Spending",
    spendingHint: "Purchases, excluding fees",
    interest: "Interest",
    interestHint: "Interest you recorded",
    fees: "Fees",
    feesHint: "All actual recorded costs",
    everydayPicture: "THE EVERYDAY PICTURE",
    spendingRhythm: "Spending rhythm",
    byDay: "By day",
    noSpendingPeriod: "No spending recorded in this period.",
    purchasesOnlyNote: "Purchases only. Fees and transfers are shown separately.",
    whereItWent: "WHERE IT WENT",
    spendingMix: "Spending mix",
    categoriesAppearNote: "Categories will appear after your first expense.",
    yourAccounts: "Your accounts",
    manageAccounts: "Manage accounts",
    recentActivity: "Recent activity",
    viewAll: "View all",
    activityUnavailable: "Activity unavailable",
    startMoneyStory: "Start your money story",
    startMoneyStoryDesc: "Your first entry is a small step toward a clearer picture.",
    addAnEntry: "Add an entry",
    moneyInBalance: "Money in balance",
    independentBalancesDesc: "Independent balances, checked against your activity.",
    periodStartingMoney: "Period starting money",
    incomePlusInterest: "Income + interest",
    spendingPlusFees: "Spending + fees",
    periodEndingMoney: "Period ending money",
    figuresDisagreePrefix: "Figures disagree by",
    figuresDisagreeSuffix: ". Refresh, then contact support if the gap remains.",
    balancesAgree: "Balances and recorded flows agree.",
    movedBetweenAccounts: "moved between your accounts. Only transfer fees reduce your wealth.",
    interestFeesCashMovements: "Interest, fees & cash movements",
    bankAdminFees: "Bank / admin fees",
    transactionFees: "Transaction fees",
    transferFees: "Transfer fees",
    bankToCash: "Bank or wallet → cash",
    cashToBank: "Cash → bank or wallet",
    interestByAccount: "Interest by account",
    noInterestPeriod: "No interest recorded in this period.",
    cashMovementsNote: "Cash movements are internal transfers, excluded from income and spending.",
    chartHiddenPrivacy: "Chart hidden for display privacy",

    // Label Periode Dropdown
    "this-month": "This month",
    "last-month": "Last month",
    "last-30": "Last 30 days",
    "this-year": "This year",
    "all-time": "All time",
    custom: "Custom range",

    // Entry dialog — quick actions
    atmWithdrawal: "ATM Withdrawal",
    atmWithdrawalHint: "Get cash from ATM",
    ewalletTopup: "Top-up E-wallet",
    ewalletTopupHint: "Top up a digital wallet",

    // Entry dialog — transfer fee presets
    feePresetFree: "Free",
    feePresetBiFast: "BI-FAST",
    feePresetOnline: "Online",
    feePresetOther: "Other",

    // Entry dialog — interest tax
    interestTaxLabel: "Interest tax (WHT)",
    interestTaxPct: "20%",
    netReceived: "Net received",

    // Entry dialog — double-fee warning
    doubleFeeWarning: "A fee-bearing transfer already exists on this date — check for duplicates.",

    // Account dialog — fee schedule section
    adminFeeSchedule: "Monthly fee",
    adminFeeAmount: "Fee amount",
    adminFeeDay: "Charge day (1–31)",
    adminFeeWaiveLabel: "Waive if balance ≥",
    adminFeeWaiveHint:
      "The balance on the day before the charge date is used for checking. You can always click 'Skip this month' if the bank does not charge.",
    adminFeeLabel: "Fee label",
    startThisMonth: "Charge this month",
    startThisMonthHint:
      "The charge day has already passed this month. Check to charge anyway this month.",
    adminFeeNone: "No monthly fee schedule",

    // App notifications — fee posting
    feePostedTitle: "Fee posted",
    feeNeedsAttentionTitle: "Insufficient balance",
    skipThisMonth: "Skip this month",

    // Dashboard — fee breakdown
    interestTaxDash: "Interest tax",
    feeKindBiFast: "BI-FAST fees",
    feeKindOnline: "Online transfer fees",
    feeKindAtm: "ATM / cash withdrawal fees",
    feeKindTopup: "E-wallet top-up fees",
    feeKindOther: "Other transfer fees",
  },
};

export type TranslationKey = keyof typeof translations.id;

const LanguageContext = createContext<{
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
} | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>("id");

  useEffect(() => {
    const saved = localStorage.getItem("maylis_lang") as Language | null;
    if (saved === "id" || saved === "en") {
      setLangState(saved);
    }
  }, []);

  const setLang = (newLang: Language) => {
    setLangState(newLang);
    localStorage.setItem("maylis_lang", newLang);
  };

  const toggleLang = () => {
    setLang(lang === "id" ? "en" : "id");
  };

  const t = (key: TranslationKey): string => {
    return translations[lang][key] ?? translations.en[key] ?? key;
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      lang: "id" as Language,
      setLang: () => {},
      toggleLang: () => {},
      t: (key: TranslationKey) => translations.id[key] ?? key,
    };
  }
  return ctx;
}

// Komponen Tombol Pengubah Bahasa (Gaya Persis Button Outline Aplikasi)
export function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, toggleLang } = useLanguage();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={toggleLang}
      className={`px-3 font-bold ${className}`}
      title={lang === "id" ? "Switch to English" : "Ganti ke Bahasa Indonesia"}
    >
      {lang === "id" ? "🇮🇩 ID" : "🇬🇧 EN"}
    </Button>
  );
}
