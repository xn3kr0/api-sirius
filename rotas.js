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
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    if (!query) {
        return res.status(400).json({ error: 'O parâmetro de busca "q" é obrigatório.' });
    }

    const limit = Math.min(parseInt(req.query.limit, 10) || 5, 20);

    try {
        // Passa um objeto com o país (BR) e idioma (pt) para forçar resultados nacionais
        const result = await yts({
            query: query,
            hl: 'pt',
            gl: 'BR',
            location: 'Brazil'
        });

        const rawVideos = result?.videos || [];

        const videos = rawVideos.slice(0, limit).map((video) => ({
            id: video.videoId,
            title: video.title,
            url: video.url,
            duration: video.timestamp,
            views: video.views,
            thumbnail: video.thumbnail,
            channel: video.author?.name || 'Desconhecido'
        }));

        return res.json(videos);
    } catch (error) {
        console.error('Erro ao buscar no YouTube:', error);
        return res.status(500).json({ error: 'Erro interno ao realizar a busca.' });
    }
});


module.exports = router;
