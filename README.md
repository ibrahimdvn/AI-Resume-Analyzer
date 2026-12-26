<div align="center">

![AI Resume Analyzer Logo](public/banner.png)

[![Canlı Demo](https://img.shields.io/badge/▶%20Demo-Canlı%20Görüntüle-C6F420?style=for-the-badge&labelColor=111111)](https://github.com/)

# AI Resume Analyzer

**PDF ve DOCX formatındaki CV’leri yerel olarak ayrıştıran, deterministik ATS uyumluluğu ölçen ve açık kaynak iş ilanlarıyla beceri bazlı eşleştirme yapan gizlilik odaklı kariyer analiz platformu.**

[![React](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-111111?style=flat-square)](#mimari-ve-teknoloji-yığını)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-111111?style=flat-square)](#mimari-ve-teknoloji-yığını)
[![Model](https://img.shields.io/badge/Local%20LLM-SmolLM2--135M--Instruct-C6F420?style=flat-square&labelColor=111111)](#güvenilirlik-ve-grounding)
[![SQLite](https://img.shields.io/badge/Database-SQLite-111111?style=flat-square)](#mimari-ve-teknoloji-yığını)

</div>

---

## Genel Bakış

**AI Resume Analyzer**, klasik "CV'yi üçüncü taraf API'ye gönderip uzun metin döndüren" araçlardan farklı olarak **kanıtlı analiz (grounding), deterministik puanlama ve yerel işleme (privacy-first)** ilkeleri üzerine kurulmuştur. Arayüzünde yapay zekâ şablon klişelerinden uzak, sade **Swiss / Editorial** tasarım dili benimsenmiştir.

### Temel Özellikler
- **Yerel Belge Ayrıştırma:** PDF (`pdfplumber`) ve DOCX (`python-docx`) dosyalarını geçici olarak işler; taranmış (metin içermeyen) PDF'lerde OCR uyarısı verir.
- **Şeffaf ATS Puanlaması:** Rastgele LLM tahmini yerine kod tarafında ağırlıklı, deterministik hesaplama.
- **Kanıtlı (Grounded) Raporlama:** `HuggingFaceTB/SmolLM2-135M-Instruct` modeli yerel olarak indirilir ve yalnızca CV metninde birebir yer alan alıntıları JSON şemasıyla doğrular.
- **Uyarlanmış Taslak Çıktısı:** Desteklenen ifade kalıplarını yeni deneyim uydurmadan iyileştirir, yapılan her değişikliği gösterir ve sonucu DOCX olarak dışa aktarır.
- **Beceri Bazlı İş Eşleştirme:** Jobicy ve Arbeitnow’un herkese açık API’lerinden alınan ilanları tarayıcı tarafında CV becerileriyle karşılaştırır.
- **Hesap ve Geçmiş Yönetimi:** Koyu/açık tema, profil resmi kırpma, oturum güvenliği, geçmiş kayıt yönetimi ve güvenli hesap silme.

---

## Mimari ve Teknoloji Yığını

| Katman | Teknoloji / Yaklaşım | Sorumluluk |
| :--- | :--- | :--- |
| **Frontend** | React + Vite | Tek sayfa uygulaması (SPA), istemci tarafı iş eşleştirme ve tema yönetimi |
| **Backend** | FastAPI (Python) | Belge ayrıştırma, deterministik ATS hesaplama, oturum ve hesap yönetimi |
| **Yerel LLM** | `HuggingFaceTB/SmolLM2-135M-Instruct` | `.hf-cache` altında yerel çalışan, CV alıntılarını seçip doğrulayan model |
| **Veri Saklama** | SQLite (`app.db`) + Tarayıcı Deposu | Hesaplar, oturumlar ve iş eşleştirmeleri SQLite'ta; CV analiz özetleri tarayıcıda |
| **İlan Kaynakları** | Jobicy & Arbeitnow API | Herkese açık ilk sayfa ilanları (15 dk bellek içi önbellekli) |

> **Tasarım ve Tipografi Notu:** Arayüz fontları (*DM Sans* ve *Manrope*) ve simgeler derlemeye dahildir; çalışma zamanında Google Fonts gibi harici bir bağlantıya ihtiyaç duymaz.

---

## ATS Puanlama Formülü

ATS skoru **100 üzerinden** tamamen deterministik olarak hesaplanır:

| Kriter | Ağırlık | Puanlama Kuralı |
| :--- | :---: | :--- |
| **Bölüm yapısı** | **25** | Tespit edilen deneyim, eğitim, beceri, proje ve sertifika bölümlerine göre (maks. 25) |
| **Okunabilirlik** | **20** | 180–900 kelime: **20** · 120–179 kelime: **14** · Diğer aralıklar: **8** |
| **Beceri kapsamı** | **20** | Tespit edilen her teknik beceri için 2 puan (maks. 20) |
| **Somut kanıt** | **20** | Yüzde/rakam kullanımı: **12** · Proje veya başarı sinyali: **8** |
| **İletişim bilgileri** | **15** | E-posta: **8** · Telefon: **7** |

### İş İlanı Eşleştirme Sınırları
- Jobicy ve Arbeitnow’un herkese açık API’lerinin ilk sayfalarından alınan ilanlar, CV’deki desteklenen teknik becerilerle **tarayıcıda** karşılaştırılır.
- En az 1 ortak becerisi olan ilanlar eşleşme sayısına göre sıralanır (maks. 100 sonuç).
- Bir kaynak erişilemez olduğunda kısmi sonuç uyarısı gösterilir.
- Bu sıralama işe alınma olasılığını ölçmez; konum ve başvuru koşulları ilanın kaynağında ayrıca kontrol edilmelidir.
- **Ticari Kullanım Notu:** Arbeitnow ticari kullanım için sağlayıcıyla anlaşma gerektirebilir; dağıtımdan önce kullanım koşullarını doğrulayın.

---

## Güvenilirlik ve Grounding

- **Aşamalı Yanıt Akışı:** Genel değerlendirme, tespit edilen beceri ve bölüm başlıklarından anında oluşturulur. Yerel model alıntıları arka planda hazırlar (ilk indirme/yükleme zaman alabilir).
- **Şema Doğrulama:** Model çıktısı JSON şemasıyla doğrulanır ve **yalnızca CV metninde birebir geçen alıntılar** rapora eklenir. Model kullanılamazsa veya yanıt doğrulanamazsa bu durum açıkça belirtilir.
- **Halüsinasyon Koruması:** Yeniden yazım önerileri, yeni deneyim veya başarı uydurmadan mevcut ifadelerin nasıl ölçülebilir hale getirileceğini gösteren şablon aksiyonlarıdır.
- **DOCX Taslak Uyarısı:** Dışa aktarılan taslak çıkarılan metinden yeniden oluşturulduğu için orijinal dosyanın tablo, görsel ve üst/altbilgi düzeni korunmaz; kullanıcı indirdikten sonra taslağı kontrol etmelidir.

---

## Gizlilik ve Güvenlik

- **Geçici Dosya İşleme:** PDF/DOCX dosyaları yerel backend'de geçici olarak işlenir ve işlem bitince silinir. CV metni hiçbir üçüncü taraf LLM API'sine gönderilmez.
- **İstemci Tarafı İlan Eşleştirme:** İş eşleştirme sırasında CV yalnızca tarayıcıda okunur; sunucuya CV dosyası veya metni gönderilmez. İlan API'lerine CV/beceri bilgisi içermeyen istekler atılır (sağlayıcılar bağlantı IP'sini görebilir).
- **Ayrık Geçmiş Saklama:**
  - *CV Analiz Geçmişi:* Ham dosya değil, yalnızca ad, tarih, puan ve yapılandırılmış özet **ilgili tarayıcıda hesap kimliğine göre** saklanır (farklı tarayıcılarda eşitlenmez).
  - *İş Eşleştirme Geçmişi:* İlan özetleri, bağlantılar ve eşleşen beceriler sunucudaki SQLite veritabanında hesap bazında tutulur.
- **Hesap ve Oturum Güvenliği:**
  - Oturum çerezleri `Secure`, `HttpOnly` ve `SameSite=Strict` bayraklarını kullanır.
  - Profil görselleri (maks. 2 MB JPEG/PNG/WebP) tarayıcıda kırpılıp küçültülerek SQLite'ta saklanır.
  - Şifre değişikliği mevcut şifre gerektirir ve diğer tüm oturumları kapatır.
  - Hesap silme işlemi şifre + onay gerektirir; sunucudaki tüm hesap verileri ve işlemin yapıldığı tarayıcıdaki CV analiz geçmişi silinir (diğer tarayıcılardaki yerel kayıtlar otomatik silinemez).
- **Eski Sürüm Verileri:** Hesapla ilişkilendirilmemiş eski tarayıcı kayıtları hiçbir hesaba atanmaz, gösterilmez ve otomatik silinmez.

---

## Ana Ekranlar

- **Landing:** Değer önerisi, çalışma adımları ve örnek analiz raporu
- **Dashboard:** Son analizler ve özet metrikler
- **Yeni Analiz:** PDF/DOCX yükleme, genel özet, içerik iyileştirme ve kariyer yolu
- **İş Eşleştirme:** CV seçimi ve birden fazla kaynaktan alınan ilanların beceriye göre sıralanması
- **Geçmiş:** Önceki yapılandırılmış rapor ve eşleştirmelere hızlı erişim
- **Hesap Ayarları:** Profil resmi, şifre değiştirme ve hesap silme

*Sayfa yenilendiğinde açık ekran ve kaydedilmiş raporlar korunur; gizlilik gereği ham CV veya kaydedilmemiş işlemler geri yüklenmez.*

---

## Kurulum ve Çalıştırma

### 1. Ortam Değişkenleri
`.env.example` dosyasını `.env` olarak kopyalayın. İlan çekme işlemi için internet bağlantısı gerekir; **herhangi bir API anahtarı gerekmez**.

> Yeni oturum sistemine geçişte mevcut kullanıcıların bir kez yeniden giriş yapması gerekir.

### 2. Yerel Geliştirme (Windows PowerShell / Terminal)

```powershell
npm.cmd install
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd start
