const express   = require('express');
const router    = express.Router();
const adminAuth = require('../middleware/adminAuth');
const Card      = require('../models/Card');
const { isObjectIdOrHexString } = require('mongoose');
const { createCardFromPubMed } = require('../services/claudePipeline');
const { runAutoDiscovery }     = require('../services/autoDiscovery');

const STATUSES = ['draft', 'published', 'archived'];
router.param('id', (req, res, next, id) =>
  isObjectIdOrHexString(id) ? next() : res.status(400).json({ message: 'Invalid card ID' }));

// A whole number from 0 to `max`, or the fallback when it is missing or unusable.
const count = (value, fallback, max) =>
  Number.isInteger(value) && value >= 0 ? Math.min(value, max) : fallback;

// GET /api/admin/drafts — list draft cards
router.get('/drafts', adminAuth, async (req, res, next) => {
  try {
    const drafts = await Card.find({ status: 'draft' })
      .populate('category', 'name emoji slug')
      .sort({ createdAt: -1 });
    res.json(drafts);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/cards/:id — publish or archive
router.patch('/cards/:id', adminAuth, async (req, res, next) => {
  try {
    const status = req.body.status ?? 'published';
    if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    const card = await Card.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    );
    if (!card) return res.status(404).json({ message: 'Not found' });
    res.json(card);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/cards/:id — discard draft
router.delete('/cards/:id', adminAuth, async (req, res, next) => {
  try {
    const card = await Card.findByIdAndDelete(req.params.id);
    if (!card) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/run-pipeline — trigger Claude pipeline for given PMIDs
router.post('/run-pipeline', adminAuth, async (req, res, next) => {
  try {
    const targets = req.body.targets; // [{ pmid, categorySlug }]
    if (!Array.isArray(targets) || targets.length === 0 || targets.length > 20 || !targets.every(t => t && typeof t === 'object')) {
      return res.status(400).json({ message: 'targets array required (1 to 20 items)' });
    }
    const results = [];
    for (const { pmid, categorySlug } of targets) {
      try {
        const card = await createCardFromPubMed({ pmid, categorySlug });
        results.push({ pmid, status: 'ok', cardId: card._id, title: card.title });
      } catch (err) {
        results.push({ pmid, status: 'error', message: err.message });
      }
    }
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

// One discovery at a time: two runs would fetch and write the same items twice.
let discovering = false;

// POST /api/admin/run-discovery — trigger multi-API auto-discovery
router.post('/run-discovery', adminAuth, async (req, res) => {
  if (discovering) return res.status(409).json({ message: 'Discovery is already running', status: 'running' });
  discovering = true;
  try {
    // Run async — respond immediately so GitHub Actions doesn't timeout
    res.json({ message: 'Discovery started', status: 'running' });
    await runAutoDiscovery({
      youtubePerKeyword: count(req.body.youtubePerKeyword, 2, 10),
      wikiTopics:        count(req.body.wikiTopics, 10, 50),
      nasaCount:         count(req.body.nasaCount, 5, 20),
      redditPerSub:      count(req.body.redditPerSub, 5, 25),
    });
  } catch (err) {
    // Already responded — just log
    console.error('run-discovery error:', err.message);
  } finally {
    discovering = false;
  }
});

module.exports = router;
