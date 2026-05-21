const mongoose = require('mongoose');

const checkSchema = new mongoose.Schema({
    views: { type: Number, default: null },
    fetchedAt: { type: Date, default: null }
}, { _id: false });

const monitorSchema = new mongoose.Schema({
    reelUrl: { type: String, required: true },
    accountTag: { type: String, required: true },
    caption: { type: String, default: '' },
    thumbnailUrl: { type: String, default: '' },
    ownerUsername: { type: String, default: '' },
    initialViews: { type: Number, default: 0 },
    check24h: { type: checkSchema, default: () => ({ views: null, fetchedAt: null }) },
    check48h: { type: checkSchema, default: () => ({ views: null, fetchedAt: null }) },
    check72h: { type: checkSchema, default: () => ({ views: null, fetchedAt: null }) },
    bonusEarned: { type: Number, default: 0 },
    startTime: { type: Date, default: Date.now },
    completed: { type: Boolean, default: false }
});

module.exports = mongoose.model('Monitor', monitorSchema);
