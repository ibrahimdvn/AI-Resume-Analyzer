const SKILLS = [
  'javascript','typescript','react','node.js','python','sql','mongodb','postgresql','mysql',
  'git','docker','kubernetes','aws','azure','gcp','figma','jira','scrum','agile','linux',
  'excel','power bi','tableau','tensorflow','pytorch','machine learning','data analysis',
  'c#','.net','java','spring','html','css','api','rest','graphql','ci/cd','seo','google analytics'
]

const SECTION_PATTERNS = {
  deneyim: /(?:iş deneyimi|deneyim|experience|work history|employment)/i,
  egitim: /(?:eğitim|egitim|education|öğrenim|ogrenim)/i,
  beceriler: /(?:beceri|yetenek|skills|technical skills|kompetans)/i,
  projeler: /(?:projeler|projects|portfolio)/i,
  sertifikalar: /(?:sertifika|certifications|licenses)/i,
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function extractProfile(text) {
  const lower = text.toLocaleLowerCase('tr')
  const normalized = lower
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
  const skills = SKILLS.filter((skill) => lower.includes(skill))
  const sections = Object.fromEntries(
    Object.entries(SECTION_PATTERNS).map(([key, pattern]) => [
      key,
      pattern.test(normalized) || (key === 'egitim' && /egitim|education/.test(normalized)),
    ])
  )

  const email = text.match(/[A-Z0-Z._%+-]+@[A-Z0-Z.-]+\.[A-Z]{2,}/gi)?.[0] || null
  const phone = text.match(/(?:\+90|0)\s*(?:\d[\s-]*){10}/)?.[0] || null
  const name = text.split(/\n|  +/).map((item) => item.trim()).find((item) =>
    item && item.length >= 3 && item.length <= 48 && /^[A-Za-zÇĞİÖŞÜçğıöşü\s.'-]+$/.test(item)
  ) || 'CV sahibi'

  return { name, email, phone, skills, sections }
}

export function calculateAts(text, profile) {
  const length = text.trim().length
  const wordCount = text.split(/\s+/).filter(Boolean).length
  const criteria = [
    {
      key: 'structure',
      label: 'Bölüm yapısı',
      weight: 25,
      score: 0,
      detail: 'Deneyim, eğitim ve beceri bölümleri',
    },
    {
      key: 'readability',
      label: 'Okunabilirlik',
      weight: 20,
      score: wordCount >= 180 && wordCount <= 900 ? 20 : wordCount >= 120 ? 14 : 8,
      detail: `${wordCount} kelime`,
    },
    {
      key: 'skills',
      label: 'Beceri kapsama',
      weight: 20,
      score: Math.min(20, profile.skills.length * 2),
      detail: `${profile.skills.length} teknik beceri`,
    },
    {
      key: 'contact',
      label: 'İletişim bilgileri',
      weight: 15,
      score: (profile.email ? 8 : 0) + (profile.phone ? 7 : 0),
      detail: profile.email && profile.phone ? 'E-posta ve telefon mevcut' : 'İletişim alanı eksik',
    },
    {
      key: 'evidence',
      label: 'Somut kanıt',
      weight: 20,
      score: (/%|\d+/.test(text) ? 12 : 4) + (/project|proje|başarı|achievement/i.test(text) ? 8 : 0),
      detail: /%|\d/.test(text) ? 'Nicel ifadeler tespit edildi' : 'Nicel kanıt zayıf',
    },
  ]

  const presentSections = Object.values(profile.sections).filter(Boolean).length
  criteria[0].score = Math.min(25, presentSections * 6)

  const total = criteria.reduce((sum, item) => sum + Math.round(item.score), 0)
  return { total: Math.min(100, total), criteria, wordCount, length }
}

export function findSourceSnippet(text, term, fallbackStart = 0) {
  const index = text.toLowerCase().replace(/\u0307/g, '').indexOf(term.toLowerCase().replace(/\u0307/g, ''))
  if (index >= 0) {
    return text.slice(Math.max(0, index - 45), Math.min(text.length, index + term.length + 95)).trim()
  }
  return text.slice(fallbackStart, Math.min(text.length, fallbackStart + 140)).trim()
}

export function analyzeResume(text) {
  const profile = extractProfile(text)
  const ats = calculateAts(text, profile)
  const hasMetrics = /%|\d+\s*(?:%|kişi|müşteri|adet|tl|billion|million)/i.test(text)
  const hasProjects = /project|proje/i.test(text)
  const strengths = []
  const weaknesses = []

  if (profile.skills.length >= 5) {
    strengths.push({
      title: 'Teknik beceri çeşitliliği',
      detail: `${profile.skills.slice(0, 5).join(', ')} dahil ${profile.skills.length} beceri tespit edildi.`,
      source: findSourceSnippet(text, profile.skills[0], 0),
    })
  }
  if (profile.sections.deneyim || /experience|deneyim|iş deneyimi/i.test(text)) {
    strengths.push({
      title: 'Deneyim bölümü mevcut',
      detail: 'CV’de iş deneyimi veya görev geçmişi bulunuyor.',
      source: findSourceSnippet(text, 'experience', 0) || findSourceSnippet(text, 'deneyim', 0),
    })
  }
  if (hasProjects) {
    strengths.push({
      title: 'Proje odaklı kanıt',
      detail: 'Projeler veya uygulamalı çalışmalar görünür.',
      source: findSourceSnippet(text, 'proje', 0),
    })
  }

  if (!hasMetrics) weaknesses.push({
    title: 'Zayıf nicel kanıt',
    detail: 'Başarılar sayı, yüzde veya somut çıktı ile desteklenmemiş.',
    source: findSourceSnippet(text, 'başarı', 0),
  })
  if (!profile.sections.egitim) weaknesses.push({
    title: 'Eğitim bölümü belirsiz',
    detail: 'Başlık veya okul/program bilgisi CV metninde açıkça bulunmuyor.',
    source: findSourceSnippet(text, 'eğitim', 0),
  })
  if (!profile.sections.sertifikalar) weaknesses.push({
    title: 'Sertifika görünürlüğü düşük',
    detail: 'Sertifika bölümü veya doğrulanabilir kimlikler açıkça yer almamış.',
    source: findSourceSnippet(text, 'sertifika', 0),
  })

  const rewriteCards = [
    {
      label: 'Deneyim',
      current: findSourceSnippet(text, 'sorumluluk', 20),
      proposed: 'Sorumluluk aldığım süreçte kullanılan teknoloji, uygulanan aksiyon ve ölçülebilir sonucu tek cümlede belirtin.',
      priority: 'Yüksek',
    },
    {
      label: 'Etki',
      current: findSourceSnippet(text, 'proje', 120),
      proposed: 'Proje kapsamında [ölçüt] açısından [yüzde/sayı] iyileştirme sağlayarak [sonuç] elde ettim.',
      priority: 'Yüksek',
    },
  ]

  const missingByCategory = {
    technical: ['Git', 'CI/CD', 'Cloud', 'SQL'].filter((item) => !profile.skills.includes(item.toLowerCase())),
    product: ['Proje sonucu', 'Ölçülebilir başarı', 'Takım katkısı'].filter((item) => !text.toLocaleLowerCase('tr').includes(item.toLocaleLowerCase('tr'))),
  }

  return {
    profile,
    ats,
    strengths,
    weaknesses,
    rewriteCards,
    missingByCategory,
    summary: profile.skills.length
      ? `${profile.name} profili ${profile.skills.length} teknik beceri ve ${profile.sections.deneyim ? 'deneyim' : 'belirgin deneyim bölümü'} sinyalini içeriyor. ATS uyumu, bölümlendirme ve somut kanıtların artırılmasıyla güçlenebilir.`
      : 'CV’de teknik beceri sinyali zayıf görünüyor. Rol hedeflerini destekleyen beceri, deneyim ve somut çıktılar daha belirgin hale getirilmelidir.',
  }
}

export function matchJob(resumeText, jobText) {
  const normalize = (text) => text.toLowerCase().replace(/\u0307/g, '')
  const resumeLower = normalize(resumeText)
  const jobLower = normalize(jobText)
  const hasSkill = (text, skill) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(skill)}(?![\\p{L}\\p{N}_])`, 'u').test(text)
  const requiredSkills = SKILLS.filter((skill) => hasSkill(jobLower, skill))
  const matched = requiredSkills.filter((skill) => hasSkill(resumeLower, skill))
  const missing = requiredSkills.filter((skill) => !hasSkill(resumeLower, skill))
  const denom = requiredSkills.length || 1
  const score = Math.round((matched.length / denom) * 100)

  const requirements = requiredSkills.slice(0, 8).map((skill) => ({
    skill,
    present: hasSkill(resumeLower, skill),
    evidence: hasSkill(resumeLower, skill) ? findSourceSnippet(resumeText, skill, 0) : 'CV metninde eşleşen kanıt bulunmadı.',
  }))

  return { score, matched, missing, requirements }
}
