require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cron = require('node-cron');
const axios = require('axios');
const path = require('path');
const Monitor = require('./models/Monitor');

const app = express();

app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

mongoose.connect(process.env.MONGO_URI).then(() => console.log('MongoDB connected'))
  .catch(err => console.error('MongoDB connection error:', err));

function calculateBonus(views) {
    if (views >= 3000000) return 2000;
    if (views >= 2000000) return 1000;
    if (views >= 1500000) return 750;
    if (views >= 1000000) return 500;
    if (views >= 500000)  return 250;
    if (views >= 100000)  return 150;
    if (views >= 50000)   return 100;
    if (views >= 15000)   return 50;
    return 0;
}

async function fetchInstagramData(reelUrl) {
    try {
        const resultsResponse = await axios.post(
            'https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items',
            { directUrls: [reelUrl], resultsType: 'posts', resultsLimit: 1 },
            { headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}` } }
        );
        
        const items = resultsResponse.data;
        if (items && items.length > 0) {
            return {
                views: items[0].videoPlayCount || items[0].videoViewCount || 0,
                caption: items[0].caption || '',
                thumbnailUrl: items[0].displayUrl || '',
                ownerUsername: items[0].ownerUsername || ''
            };
        }
        throw new Error('No items returned from Apify');
    } catch (error) {
        console.error('Error fetching from Apify:', error.message);
        throw error;
    }
}

cron.schedule('* * * * *', async () => {
    console.log('Running auto view check cron...');
    try {
        const activeMonitors = await Monitor.find({ completed: false });
        const now = Date.now();
        
        for (const monitor of activeMonitors) {
            const elapsed = now - monitor.startTime.getTime();
            const h24 = 60 * 1000;
            const h48 = 2 * 60 * 1000;
            const h72 = 3 * 60 * 1000;
            
            let needsUpdate = false;
            let checkKey = null;
            
            if (elapsed >= h72 && (!monitor.check72h || monitor.check72h.views === null)) {
                needsUpdate = true; checkKey = 'check72h';
            } else if (elapsed >= h48 && (!monitor.check48h || monitor.check48h.views === null)) {
                needsUpdate = true; checkKey = 'check48h';
            } else if (elapsed >= h24 && (!monitor.check24h || monitor.check24h.views === null)) {
                needsUpdate = true; checkKey = 'check24h';
            }
            
            if (needsUpdate) {
                try {
                    const data = await fetchInstagramData(monitor.reelUrl);
                    monitor[checkKey] = { views: data.views, fetchedAt: new Date() };
                    
                    if (checkKey === 'check72h') {
                        monitor.bonusEarned = calculateBonus(data.views);
                        monitor.completed = true;
                    }
                    
                    if (!monitor.thumbnailUrl) monitor.thumbnailUrl = data.thumbnailUrl;
                    if (!monitor.ownerUsername) monitor.ownerUsername = data.ownerUsername;
                    
                    await monitor.save();
                } catch (err) {
                    console.error(`Failed to update ${monitor.id}:`, err.message);
                }
            }
        }
    } catch (err) {
        console.error('Cron job error:', err);
    }
});

app.get('/', async (req, res) => {
    try {
        const monitors = await Monitor.find().sort({ startTime: -1 });
        res.render('dashboard', { monitors, path: '/' });
    } catch (err) {
        res.status(500).send('Database Error');
    }
});

app.get('/add', (req, res) => {
    res.render('add', { path: '/add', error: null });
});

app.post('/add', async (req, res) => {
    const { reelUrl, accountTag } = req.body;
    try {
        let initialViews = 0, caption = '', thumbnailUrl = '', ownerUsername = '';
        try {
            const data = await fetchInstagramData(reelUrl);
            initialViews = data.views;
            caption = data.caption;
            thumbnailUrl = data.thumbnailUrl;
            ownerUsername = data.ownerUsername;
        } catch (apiErr) {
            console.error('Initial fetch failed, saving with 0 views');
        }
        
        const monitor = new Monitor({
            reelUrl,
            accountTag,
            initialViews,
            caption,
            thumbnailUrl,
            ownerUsername
        });
        
        await monitor.save();
        res.redirect('/');
    } catch (err) {
        console.error(err);
        res.render('add', { path: '/add', error: 'Failed to add monitor.' });
    }
});

app.post('/delete/:id', async (req, res) => {
    try {
        await Monitor.findByIdAndDelete(req.params.id);
        res.redirect(req.get('referer') || '/');
    } catch (err) {
        res.status(500).send('Error deleting');
    }
});

app.get('/history', async (req, res) => {
    try {
        const monitors = await Monitor.find({ completed: true }).sort({ 'check72h.fetchedAt': -1 });
        const totalBonus = monitors.reduce((sum, m) => sum + m.bonusEarned, 0);
        res.render('history', { monitors, totalBonus, path: '/history' });
    } catch (err) {
        res.status(500).send('Database Error');
    }
});

app.get('/stats', async (req, res) => {
    try {
        const allMonitors = await Monitor.find();
        const totalMonitored = allMonitors.length;
        const totalBonus = allMonitors.reduce((sum, m) => sum + m.bonusEarned, 0);
        
        let bestReel = null;
        let maxViews = -1;
        const breakdown = { 'Nizal Makeovers': 0, 'Team in Kochi': 0, 'Other': 0 };
        
        allMonitors.forEach(m => {
            const maxV = Math.max(m.initialViews || 0, m.check24h?.views || 0, m.check48h?.views || 0, m.check72h?.views || 0);
            if (maxV > maxViews) {
                maxViews = maxV;
                bestReel = m;
            }
            if (breakdown[m.accountTag] !== undefined) breakdown[m.accountTag]++;
            else breakdown['Other']++;
        });
        
        res.render('stats', { totalMonitored, totalBonus, bestReel, maxViews, breakdown, path: '/stats' });
    } catch (err) {
        res.status(500).send('Database Error');
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
