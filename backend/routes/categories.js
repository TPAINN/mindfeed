const express  = require('express');
const router   = express.Router();
const Category = require('../models/Category');

router.get('/', async (req, res, next) => {
  try {
    const cats = await Category.find({ isActive: true }).sort({ order: 1 });
    res.json(cats);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
