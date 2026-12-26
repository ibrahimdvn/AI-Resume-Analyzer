import * as pdfjsLib from 'pdfjs-dist'
import mammoth from 'mammoth'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export async function extractResumeText(file) {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Dosya boyutu 10 MB sınırını aşıyor.')
  }

  const extension = file.name.split('.').pop()?.toLowerCase()
  let text = ''

  if (extension !== 'pdf' && extension !== 'docx') {
    throw new Error('Yalnızca PDF ve DOCX dosyaları desteklenir.')
  }
  try {
    if (extension === 'pdf') {
      const buffer = await file.arrayBuffer()
      const task = pdfjsLib.getDocument({ data: buffer })
      try {
        const pdf = await task.promise
        const pages = []
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          const page = await pdf.getPage(pageNumber)
          const content = await page.getTextContent()
          pages.push(content.items.map((item) => item.str || '').join(' '))
        }
        text = pages.join('\n')
      } finally {
        await task.destroy()
      }
    } else {
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
      text = result.value
    }
  } catch (error) {
    throw new Error('Dosya okunamadı. Geçerli ve şifresiz bir PDF veya DOCX seçin.', { cause: error })
  }

  const clean = text.replace(/\s+/g, ' ').replace(/\u00ad/g, '').trim()
  if (clean.length < 80) {
    throw new Error('Bu dosyada okunabilir metin bulunamadı. Taranmış PDF ise önce OCR uygulayın.')
  }

  return clean
}
