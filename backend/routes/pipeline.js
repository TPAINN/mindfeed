const express = require('express')
const router = express.Router()
const adminAuth = require('../middleware/adminAuth')
const { createCardFromPubMed, isPmid } = require('../services/claudePipeline')

// POST /api/pipeline/pubmed — admin only: it calls outside services and writes a draft card
// body: { pmid: "12345678", categorySlug: "psychology" }
router.post('/pubmed', adminAuth, async (req, res, next) => {
  try {
    const { pmid, categorySlug } = req.body
    if (!isPmid(pmid) || typeof categorySlug !== 'string' || !categorySlug) {
      return res.status(400).json({ message: 'A numeric pmid and a categorySlug are required' })
    }
    const card = await createCardFromPubMed({ pmid, categorySlug })
    res.status(201).json({ message: 'Card created (draft)', card })
  } catch (err) {
    next(err)
  }
})

module.exports = router
