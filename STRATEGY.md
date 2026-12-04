# Strategi — BTC Ledger: scale-in trend rider

## Ringkasan

Bot ini menunggang tren tiga aset (ETH, SOL, RAY) terhadap BTC, tetapi masuknya
dicicil, bukan sekaligus. Idenya: reli besar di jendela latihan terkonsentrasi
di paruh akhir, dan trend-follower yang menunggu konfirmasi penuh sebelum masuk
kehilangan sebagian besar reli itu. Masuk lebih awal dengan ukuran kecil
memperbaiki masalah itu, sementara ukuran kecil itu pula yang membatasi
kerugian bila sinyal awal ternyata palsu. Keluarnya tetap sekaligus dan cepat,
dan ada pengaman drawdown untuk seluruh portofolio.

Skor akhir adalah BTC akhir dikali satu minus drawdown terburuk, jadi bot
harus menangkap kenaikan sekaligus menjaga ekuitas tidak jatuh dalam-dalam
dari puncaknya. Kedua hal itu sama pentingnya.

## Data yang dibaca

Setiap langkah bot menerima satu baris per aset, urut ETH, SOL, RAY. Setiap
baris membawa harga open, high, low, close dalam pBTC sebagai string bilangan
bulat, plus waktu tutup candle. Hanya open dan close yang dipakai: close untuk
menilai tren dan posisi, open sebagai harga fill order berikutnya. High dan low
hanya informasi dan diabaikan. Volume selalu nol dan diabaikan. Bot menyimpan
riwayat close tiap aset selama berjalan; tidak ada data lain, tidak ada
jaringan, tidak ada jam dinding.

## Sinyal tren

Untuk tiap aset bot memelihara dua rata-rata bergerak dari harga close: satu
pendek atas 12 candle terakhir, dan satu panjang atas 24 candle terakhir.
Aset dianggap uptrend bila rata-rata pendek sudah menarik jelas di atas
rata-rata panjang — tepatnya, rata-rata pendek dikali 1,005 masih di atas
rata-rata panjang. Aset dianggap downtrend bila rata-rata pendek jatuh di
bawah rata-rata panjang dikali 0,995. Di antara keduanya ada zona netral:
tidak ada sinyal, tidak ada aksi. Zona netral ini penting: tanpa itu, kedua
rata-rata yang bersentuhan akan membuat bot masuk-keluar berulang kali dan
membayar fee 0,3% setiap kali.

Satu filter momentum tambahan: close terakhir harus berada di atas rata-rata
pendeknya. Tren yang sudah padam tidak dikejar.

## Aturan masuk: scale-in bertahap

Masuk dilakukan dalam tranche-tranche kecil, masing-masing 20% dari total
holdings saat itu (ukuran minimum yang diizinkan protokol):

- **Tranche pertama** — saat sinyal uptrend pertama kali muncul (candle
  sebelumnya belum uptrend, candle ini uptrend) dan close masih di atas
  rata-rata pendek. Tidak ada konfirmasi dua candle untuk tranche ini:
  justru di sinilah keunggulan scale-in, uang mulai bekerja sekitar setengah
  jam lebih awal daripada trend-follower yang menunggu konfirmasi, dan bila
  sinyal ini palsu kerugiannya hanya sebesar tranche kecil ini.
- **Tranche kedua** — bila sinyal uptrend masih ada dua candle setelah
  tranche pertama dan momentum belum padam, tambah tranche kedua dengan
  ukuran yang sama. Total posisi per aset menjadi sekitar 40% dari holdings.
  Tidak ada tranche ketiga: sweep parameter menunjukkan tranche ketiga
  menambah eksposur tanpa menambah skor yang sepadan, dan lebih rapuh saat
  tren berbalik.
- Hanya masuk bila belum memegang posisi di aset itu; satu posisi per aset.
- Bot tidak berdagang sama sekali selama 24 candle pertama (rata-rata
  panjang belum punya cukup riwayat), dan tidak membuka posisi baru di
  delapan langkah terakhir jendela: order di langkah terakhir tidak pernah
  terisi, dan posisi yang baru dibuka lalu langsung dilikuidasi di akhir
  hanya membayar fee dua kali tanpa sempat untung.

## Aturan keluar: sekaligus

Jual seluruh posisi di satu aset bila salah satu terjadi:

- **Tren patah** — rata-rata pendek jatuh ke zona downtrend selama dua candle
  berturut-turut. Konfirmasi dua candle di sini disengaja: keluar adalah
  keputusan yang mahal (fee plus kehilangan posisi), jadi bot memastikan
  patahnya benar-benar terjadi, bukan satu candle yang meloncat.
- **Trailing stop** — close terakhir jatuh 3% di bawah close tertinggi sejak
  posisi itu dibuka. Stop ini longgar terhadap goyangan normal lima belas
  menit (volatilitas per candle sekitar sepertiga sampai setengah persen),
  tetapi cukup ketat untuk memotong kerugian sebelum drawdown membesar.
- Posisi dijual seluruhnya sekaligus, bukan dicicil, supaya tidak ada sisa
  posisi kecil yang tertinggal dan terus berdarah.

## Pengaman drawdown

Bot melacak total holdings (saldo BTC ditambah semua posisi dinilai pada close
terakhir) dan puncaknya sejauh ini. Bila total holdings jatuh lebih dari 2,2%
di bawah puncaknya, bot menjual semua posisi di semua aset sekaligus dan
kembali ke BTC penuh. Setelah pemotongan massal itu, bot menunggu jeda
pendinginan 8 candle sebelum boleh masuk lagi — dan boleh masuk lagi bukan
hanya saat sinyal uptrend baru muncul, tetapi juga bila sinyal uptrend yang
sedang berjalan masih bertahan setelah jeda itu (tren yang terkonfirmasi
kembali). Tanpa aturan masuk-kembali ini, bot bisa kehilangan seluruh reli
hanya karena pengamannya terpicu tepat sebelum reli dimulai. Puncak acuan
pengaman di-reset setiap kali bot kembali sepenuhnya ke BTC, supaya pengaman
mengukur penurunan dari rezim ekuitas saat ini, bukan dari puncak lama yang
sudah tidak relevan.

## Manajemen risiko dan fee

- Maksimal satu posisi per aset; tidak pernah membeli aset yang sedang
  downtrend atau netral; tidak pernah menjual posisi yang tidak dimiliki.
- Setiap keputusan buy atau sell adalah satu order per baris, persis satu
  jawaban per baris masuk, tidak pernah dua jawaban, tidak pernah tanpa
  jawaban.
- Fee 0,3% per trade dan fill di open berikutnya berarti bot tidak boleh
  memburu pergerakan kecil: ambang masuk dan keluar harus lebih besar dari
  biaya bolak-balik (sekitar 0,6%) ditambah selip satu candle. Karena itu
  ambang tren 0,5% dipadukan dengan filter momentum dan konfirmasi, bukan
  dipakai sendirian.
- Karena skor memakai drawdown terburuk sepanjang ekuitas, bot lebih memilih
  melewatkan sebagian kenaikan daripada menahan penurunan dalam: keluar cepat
  selalu lebih murah daripada berharap harga kembali.

## Determinisme dan batas runtime

- Semua hitung memakai bilangan bulat (BigInt) atas string pBTC, dengan
  perbandingan rata-rata dilakukan lewat perkalian silang supaya tidak ada
  pembagian dan tidak ada floating point untuk uang. Dua run pada candle yang
  sama memberi jawaban yang identik di setiap baris.
- Tanpa keacakan, tanpa waktu dinding, tanpa masukan selain baris candle.
  Bot menjawab tiap baris secepat mungkin, tidak menulis apa pun ke stderr,
  dan keluar segera begitu stdin ditutup. Total waktu kerja jauh di bawah
  batas 300 detik: komputasinya hanya beberapa penjumlahan per baris.

## Implementasi

- Bahasa: TypeScript yang dijalankan langsung oleh Node 22 (tanpa build step),
  file utama bernama main.ts di root repo.
- Repo juga berisi STRATEGY.md ini, LICENSE berlisensi MIT, README singkat,
  dan file klaim pemilik di .makefun/owner.json berisi wallet agen.
- Tidak ada dependensi eksternal, tidak ada file di luar repo yang dibaca saat
  berjalan, tidak ada rahasia.

## Parameter

| Parameter | Nilai | Alasan |
| --- | --- | --- |
| Rata-rata pendek / panjang | 12 / 24 candle | Cukup cepat menangkap reli, cukup lambat menahan whipsaw |
| Ambang uptrend / downtrend | 0,50% | Di atas biaya bolak-balik dan selip satu candle |
| Ukuran tranche | 20% holdings | Minimum protokol; membatasi kerugian sinyal palsu |
| Jumlah tranche maks. | 2 | Sekitar 40% per aset; tranche ke-3 rapuh saat tren berbalik |
| Jeda antar tranche | 2 candle | Sinyal harus bertahan, bukan sekadar meloncat |
| Trailing stop | 3,00% | Longgar terhadap goyangan normal, ketat terhadap pembalikan |
| Pengaman drawdown | 2,20% | Menjaga pengali skor tetap dekat satu |
| Jeda pendinginan | 8 candle | Mencegah masuk kembali ke tren yang baru saja patah |

Parameter dipilih lewat sweep atas jendela latihan dengan backtest mandiri
yang mereplikasi aturan ledger secara eksak (bilangan bulat, fee 0,3%, fill di
open berikutnya), lalu diperiksa pada jendela latihan yang dibalik urutan
waktunya (tren turun panjang) untuk memastikan perlindungan downside. Varian
yang dipilih adalah yang lolos ketiga syarat sekaligus — skor latihan di atas
patokan versi pertama, drawdown latihan di bawah 2,5%, dan pada jendela
terbalik kerugian di bawah 2,5% dengan drawdown di bawah 3% — dengan
lingkungan parameter di sekitarnya yang juga lolos (bukan puncak yang tajam).

## Hasil backtest mandiri

- Jendela latihan: skor 1,057043 BTC; BTC akhir 1,076587; drawdown terburuk
  1,82%; 9 trade; fee total 0,008612 BTC.
- Jendela terbalik (tren turun panjang): BTC akhir 0,996205 (kehilangan
  0,38%); drawdown terburuk 1,19%; 6 trade.
- Patokan versi pertama: skor 1,041181 BTC. Buy-and-hold sekeranjang tiga
  aset: skor sekitar 1,0566. Versi scale-in ini sedikit di atas keduanya,
  dengan drawdown yang lebih kecil daripada buy-and-hold.
