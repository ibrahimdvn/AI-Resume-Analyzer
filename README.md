# AI Resume Analyzer

![AI Resume Analyzer logo](public/logo.png)

AI Resume Analyzer, PDF ve DOCX formatındaki CV'leri FastAPI backend üzerinde ayrıştıran, ATS uyumluluğunu ve CV–iş ilanı eşleşmesini ölçen bir kariyer analiz platformudur. Hugging Face'ten `HuggingFaceTB/SmolLM2-135M-Instruct` modeli yerel olarak indirilir ve CV'den ilgili alıntıları seçmek için kullanılır. Arayüz Swiss/editorial prensipleri kullanır.

## Mimari kararları

- **React + Vite:** Tek sayfa uygulaması için hızlı geliştirme ve küçük derleme çıktısı.
- **Sunucu tarafı ayrıştırma:** PDF metni `pdfplumber`, DOCX metni `python-docx` ile geçici dosyada işlenir.
- **Yerel açık kaynak modeli:** Hugging Face Transformers ile `HuggingFaceTB/SmolLM2-135M-Instruct` yerel `.hf-cache` klasörüne indirilir.
- **SQLite hesapları:** Kullanıcı hesapları ve oturumları ile ayrı iş eşleştirme kayıtları `app.db` içinde saklanır.
- **Modüler analiz:** PDF/DOCX ayrıştırma ve ATS puanlama backend'de, ilan eşleştirme tarayıcıda yürütülür.
- **Deterministik puanlama:** ATS puanı rastgele LLM tahminine bırakılmaz. Kod tarafında kriter bazlı toplanır.
- **Ayrı geçmiş:** CV analiz özetleri tarayıcıda, iş eşleştirme özetleri ise hesap bazında sunucudaki SQLite veritabanında saklanır.

## Puanlama formülü

ATS puanı 100 üzerinden hesaplanır:

| Kriter | Ağırlık |
|---|---:|
| Bölüm yapısı | 25 |
| Okunabilirlik | 20 |
| Beceri kapsamı | 20 |
| İletişim bilgileri | 15 |
| Somut kanıt | 20 |

Her kriter için ek puanlama kuralları:

- Bölüm yapısı: tespit edilen deneyim, eğitim, beceri, proje ve sertifika bölümlerine göre en fazla 25 puan.
- Okunabilirlik: kelime sayısı 180–900 aralığındaysa 20 puan; 120–179 aralığında 14 puan; diğerlerinde 8 puan.
- Beceri kapsamı: tespit edilen teknik beceri başına 2 puan, en fazla 20.
- İletişim: e-posta 8 puan, telefon 7 puan.
- Somut kanıt: yüzde/rakam 12 puan; proje veya başarı sinyali 8 puan.

İş ilanları Jobicy ve Arbeitnow'un herkese açık API'lerinin ilk sayfalarından alınır. CV'deki ve ilandaki desteklenen teknik beceriler tarayıcıda karşılaştırılır; en az bir ortak becerisi olan ilanlar ortak beceri sayısına göre sıralanır ve en fazla 100 sonuç kaydedilir. Bu sıralama işe alınma olasılığını veya ilan koşullarının tamamını ölçmez; ilanın bölge ve diğer başvuru koşulları ayrıca kontrol edilmelidir. Kaynaklar sınırlıdır; tüm interneti, Türkiye ilanlarını veya tüm güncel ilanları kapsadığı garanti edilmez. Bir kaynak kullanılamadığında kısmi sonuç uyarısı gösterilir. Arbeitnow ticari kullanım için sağlayıcıyla anlaşma gerektirebilir; dağıtımdan önce kullanım koşullarını doğrulayın.

## Güvenilirlik ve grounding

Genel değerlendirme, CV'de tespit edilen beceri ve bölüm başlıklarından oluşturulur ve modelin yüklenmesi beklenmeden gösterilir. Model, alıntıları arka planda hazırlar; JSON biçimindeki yanıt şema ile doğrulanır ve yalnızca CV metninde birebir bulunan alıntılar rapora eklenir. Model kullanılamadığında veya yanıtı doğrulanamadığında bu durum raporda açıkça belirtilir. İlk model indirmesi veya yüklenmesi daha uzun sürebilir. Önceki sürüm raporlarının doğrulanmamış özetlerini görmek yerine CV'yi yeniden yükleyin.

İçerik sekmesinde desteklenen ifade kalıpları yeni deneyim veya başarı eklenmeden otomatik değiştirilir; yapılan her değişiklik gösterilir. Uyarlanmış taslak DOCX olarak indirilebilir. Taslak çıkarılan metinden yeniden oluşturulduğundan orijinal dosyanın düzeni, tablo biçimlendirmesi, görselleri ve üst/altbilgileri korunmaz; kullanıcı indirdikten sonra taslağı kontrol etmelidir. CV metni ve taslak analiz geçmişinde saklanmaz; geçmiş raporlar için CV'nin yeniden yüklenmesi gerekir.

Güçlü/zayıf yönler ve yeniden yazım kartları, yüklenen CV metninden seçilen alıntılarla desteklenir. Uygulama CV'de bulunmayan deneyim veya başarı uydurmaz. Yeniden yazım önerileri, mevcut ifadelerin nasıl ölçülebilir hale getirileceğini gösteren şablon aksiyonlarıdır.

## Gizlilik

- PDF/DOCX dosyaları yerel backend'e gönderilir ve geçici dosyalarda işlenir; işlem sonrasında geçici dosyalar silinir.
- CV metni üçüncü taraf model API'sine gönderilmez; model yerel olarak çalışır.
- İlanlar için tarayıcı sağlayıcılara CV veya beceri bilgisi içermeyen istekler gönderir; sağlayıcılar bağlantının IP adresini görebilir. Alınan genel ilanlar 15 dakika boyunca uygulama belleğinde önbelleğe alınır.
- İş eşleştirmede CV yalnızca tarayıcıda okunur; sunucuya CV metni veya dosyası gönderilmez. Hesaba bağlı iş eşleştirme geçmişinde ilan özetleri, bağlantıları ve eşleşen beceriler saklanır.
- CV analiz geçmişinde ham dosya değil yalnızca ad, tarih, puan ve yapılandırılmış analiz özeti bu tarayıcıda hesap kimliğine göre ayrı saklanır. Farklı tarayıcılarda eşitlenmez.
- Her iki geçmiş türündeki kayıtlar silme onayından sonra tek tek kaldırılabilir.
- Üst çubuktaki tema düğmesi açık ve koyu görünüm arasında geçiş yapar; tercih bu tarayıcıda saklanır. Destekleyen tarayıcılarda geçiş animasyonludur; hareketi azaltma tercihi açıksa animasyon kullanılmaz.
- Profil resimleri en fazla 2 MB'lık JPEG, PNG veya WebP dosyalarından tarayıcıda kullanıcı tarafından kırpılır, ardından küçültülerek SQLite'ta saklanır. Şifre değişikliği için mevcut şifre gerekir ve diğer oturumlar kapatılır. Çıkış yapıldığında mevcut sunucu oturumu kapatılır.
- Hesap silme şifre ve onay gerektirir; hesap, profil resmi, oturumlar, sunucudaki iş eşleştirmeleri ve silme işleminin yapıldığı tarayıcıdaki bu hesaba ait CV analizleri silinir. Diğer tarayıcılardaki kayıtlar otomatik silinemez.
- Önceki sürümlerin hesapla ilişkilendirilmemiş tarayıcı geçmişi herhangi bir hesaba atanmaz veya uygulamada gösterilmez; sahibi belirlenemediği için tarayıcıdaki eski kayıtlar otomatik silinmez.

Taranmış PDF'lerde metin bulunmazsa kullanıcıya OCR gerektiren açık bir hata gösterilir.

## Kurulum

Windows PowerShell veya Terminal:

```powershell
npm.cmd install
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd start
```

Üretim derlemesi:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run preview
```

Arayüzün yazı tipleri ve simgeleri derlemeye dahil edilir; yazı tipleri için Google Fonts'a çalışma zamanında erişim gerekmez. DM Sans dosyaları ve lisansı projede, Manrope sürümü ise kilit dosyasında tutulur. Dağıtımda `dist` klasörünün tamamını, özellikle `assets`, favicon ve lisans dosyalarını birlikte yayınlayın; eski önbelleklerin karışmaması için sürümler arası HTML önbelleğini yenileyin. Yayın sonrası farklı ekranlarda ve tarayıcılarda yazı tiplerini, simgeleri ve yerleşimi kontrol edin. Tarayıcı ve işletim sistemi farkları nedeniyle tüm cihazlarda piksel düzeyinde aynı görünüm garanti edilemez.

`vite preview` bir üretim sunucusu değildir. Herkese açık dağıtımda HTTPS sonlandıran bir ters vekil kullanın; derlenmiş arayüzü sunun ve aynı alan adındaki `/api` isteklerini yalnızca dahili FastAPI sunucusuna iletin. Oturum çerezleri `Secure`, `HttpOnly` ve `SameSite=Strict` kullanır. Yerel geliştirmede API yalnızca `localhost` veya `127.0.0.1` üzerinden HTTP ile çağrılır.

**Yayın öncesi açık nokta:** Kayıt işlemi e-posta sahipliği doğrulaması yapmaz ve mevcut bir adresi bildirir. Hesap varlığının gizlenmesi için e-posta doğrulamalı kayıt akışı gerekir. Ayrıca dağıtıma uygun istek hızı ve boyut sınırlarını, izlemeyi, yedeklemeyi ve veri erişim yetkilerini yayın ortamında yapılandırın; uygulamayı bu kontroller olmadan herkese açık yayınlamayın.

## Ortam değişkenleri

`.env.example` dosyasını `.env` olarak kopyalayın. İlanlar için internet bağlantısı gerekir. API anahtarı gerekmez. Yeni oturum sistemi için mevcut kullanıcıların bir kez yeniden giriş yapması gerekir.

## Ana ekranlar

- Landing: değer önerisi, çalışma adımları ve örnek rapor
- Dashboard: son analizler ve özet metrikler
- Yeni Analiz: PDF/DOCX yükleme, genel özet, içerik ve kariyer yolu
- İş Eşleştirme: CV seçimi ve birden fazla kaynaktan alınan ilanların beceriye göre sıralanması.
- Geçmiş: önceki yapılandırılmış raporlara hızlı erişim
- Hesap Ayarları: profil resmi, şifre değiştirme ve hesap silme

Sayfa yenilendiğinde açık ekran korunur. Kaydedilmiş rapor ve iş eşleştirmeleri yeniden açılır; gizlilik için ham CV veya henüz kaydedilmemiş işlemler yenileme sonrasında geri yüklenmez.
