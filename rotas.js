const express = require('express');
const router = express.Router();
const yts = require('yt-search');

// Rota principal
router.get('/', (req, res) => {
    res.send(`
    <h1>Página Inicial com Express</h1>
    <p>Site rodando com CommonJS!</p>
    <a href="/sobre">Ir para Sobre</a>
  `);
});

router.get('/search/youtube', async (req, res) => {
    const query = req.query.q;

    if (!query) {
        return res.status(400).json({ error: 'O parâmetro de busca "q" é obrigatório.' });
    }

    try {
        const result = await yts(query);

        const videos = result.videos.slice(0, 5).map((video) => ({
            id: video.videoId,
            title: video.title,
            url: video.url,
            duration: video.timestamp,
            views: video.views,
            thumbnail: video.thumbnail,
            channel: video.author.name
        }));

        return res.json(videos);
    } catch (error) {
        console.error('Erro ao buscar no YouTube:', error);
        return res.status(500).json({ error: 'Erro interno ao realizar a busca.' });
    }
});

module.exports = router;
