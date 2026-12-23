const express = require('express');
const router = express.Router();
const yts = require('yt-search');

const ASAL = 'https://ytdownloader.tech';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/147.0.0.0 Mobile Safari/537.36',
    Accept: '*/*',
    'Accept-Language': 'id-ID,id;q=0.9',
    Origin: ASAL,
    Referer: ASAL + '/',
};

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function tentar(fn, tentativas = 3) {
    for (let i = 1; ; i++) {
        try {
            return await fn();
        } catch (err) {
            if (i >= tentativas) throw err;
            await dormir(1500 * i);
        }
    }
}

async function pedir(url, { body, timeout = 30000, binario = false, max = 100 * 1024 * 1024 } = {}) {
    const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: body ? { ...HEADERS, 'Content-Type': 'application/json' } : HEADERS,
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${new URL(url).pathname}`);
    if (!binario) return res.json();

    if (Number(res.headers.get('content-length')) > max) throw new Error('Arquivo grande demais.');
    const partes = [];
    let total = 0;
    for await (const parte of res.body) {
        total += parte.length;
        if (total > max) throw new Error('Arquivo grande demais.');
        partes.push(parte);
    }
    return Buffer.concat(partes);
}

async function baixarAudio(link, bitrate) {
    console.log('Buscando vídeo...');
    const meta = await tentar(() => pedir(ASAL + '/api/resolve', { body: { url: link } }));
    if (!meta?.videoId || !meta?.mp3?.formatId) throw new Error('Não foi possível encontrar o áudio.');

    console.log(`Preparando: ${meta.title || meta.videoId}`);
    let audio = await tentar(() =>
        pedir(ASAL + '/api/prepare', {
            body: {
                videoId: meta.videoId,
                formatId: meta.mp3.formatId,
                media: 'audio',
                title: meta.title,
                artist: meta.channel,
            },
        })
    );

    if (audio.status !== 'ready' && audio.job) {
        const job = audio.job;
        let pronto = false;
        for (let i = 0; i < 60 && !pronto; i++) {
            await dormir(2000);
            const st = await tentar(() =>
                pedir(ASAL + '/api/prepare?job=' + encodeURIComponent(job), { timeout: 20000 })
            ).catch(() => null);
            if (st?.status === 'error' || st?.status === 'failed') {
                throw new Error('O servidor falhou ao preparar o áudio.');
            }
            if (st?.status === 'ready') {
                audio = st;
                pronto = true;
            }
        }
        if (!pronto) throw new Error('Tempo esgotado aguardando o processamento.');
    }

    const downloadUrl = audio.token
        ? `${ASAL}/api/mp3?token=${encodeURIComponent(audio.token)}&bitrate=${bitrate}`
        : audio.url || (audio.saveUrl ? ASAL + audio.saveUrl : null);
    if (!downloadUrl) throw new Error('O servidor não conseguiu preparar o MP3.');

    console.log('Baixando...');
    const buffer = await tentar(() => pedir(downloadUrl, { timeout: 120000, binario: true }));

    const ehMp3 =
        buffer.subarray(0, 3).toString() === 'ID3' ||
        (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
    if (buffer.length < 20000 || !ehMp3) throw new Error('O servidor não retornou um MP3 válido.');

    const titulo = (meta.title || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').slice(0, 80).trim();
    return { buffer, nome: `${titulo || 'audio'}.mp3` };
}

async function baixarVideo(link, desejada) {
    console.log('Buscando vídeo...');
    const meta = await tentar(() => pedir(ASAL + '/api/resolve', { body: { url: link } }));
    if (!meta?.videoId) throw new Error('Não foi possível resolver o link.');

    const lista = []
        .concat(meta.mp4 || [], meta.video || [], meta.videos || [], meta.formats || [])
        .filter((f) => f && f.formatId);
    if (!lista.length) {
        throw new Error(`Sem formato de vídeo na resposta (campos: ${Object.keys(meta).join(', ')})`);
    }

    const altura = (f) => parseInt(f.height || f.quality || f.label || f.resolution || 0, 10) || 0;
    const ordenados = lista.sort((a, b) => altura(b) - altura(a));
    const escolhido = ordenados.find((f) => altura(f) <= desejada) || ordenados[ordenados.length - 1];
    const qualidade = altura(escolhido) || desejada;

    console.log(`Preparando: ${meta.title || meta.videoId} (${qualidade}p)`);
    let video = await tentar(() =>
        pedir(ASAL + '/api/prepare', {
            body: {
                videoId: meta.videoId,
                formatId: escolhido.formatId,
                media: 'video',
                title: meta.title,
                artist: meta.channel,
            },
        })
    );

    if (video.status !== 'ready' && video.job) {
        const job = video.job;
        let pronto = false;
        for (let i = 0; i < 90 && !pronto; i++) {
            await dormir(2000);
            const st = await tentar(() =>
                pedir(ASAL + '/api/prepare?job=' + encodeURIComponent(job), { timeout: 20000 })
            ).catch(() => null);
            if (st?.status === 'error' || st?.status === 'failed') {
                throw new Error('O servidor falhou ao preparar o vídeo.');
            }
            if (st?.status === 'ready') {
                video = st;
                pronto = true;
            }
        }
        if (!pronto) throw new Error('Tempo esgotado aguardando o processamento.');
    }

    const token = video.token && encodeURIComponent(video.token);
    const candidatos = [
        video.url,
        video.saveUrl && ASAL + video.saveUrl,
        token && `${ASAL}/api/mp4?token=${token}&quality=${qualidade}`,
        token && `${ASAL}/api/video?token=${token}&quality=${qualidade}`,
        token && `${ASAL}/api/download?token=${token}`,
    ].filter(Boolean);
    if (!candidatos.length) throw new Error('O servidor não retornou link de download.');

    console.log('Baixando...');
    let buffer;
    let ultimoErro;
    for (const url of candidatos) {
        try {
            const b = await tentar(() => pedir(url, { timeout: 180000, binario: true, max: 300 * 1024 * 1024 }), 2);
            if (b.length > 50000 && b.subarray(4, 8).toString() === 'ftyp') {
                buffer = b;
                break;
            }
            ultimoErro = new Error(`Resposta não é um MP4 (${b.length} bytes)`);
        } catch (err) {
            ultimoErro = err;
        }
    }
    if (!buffer) throw new Error(`Todas as rotas de download falharam: ${ultimoErro?.message || '?'}`);

    const titulo = (meta.title || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').slice(0, 80).trim();
    return { buffer, nome: `${titulo || 'video'} (${qualidade}p).mp4` };
}

const linkValido = (u) =>
    typeof u === 'string' && /^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(u);

function falha(res, rota, error) {
    console.error(`Erro em ${rota}:`, error.message);
    return res.status(500).json({ error: error.message });
}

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
            channel: video.author.name,
        }));
        return res.json(videos);
    } catch (error) {
        console.error('Erro ao buscar no YouTube:', error);
        return res.status(500).json({ error: 'Erro interno ao realizar a busca.' });
    }
});

// GET /download/ytmp3?url=...&bitrate=128
router.get('/download/ytmp3', async (req, res) => {
    const { url, bitrate = '128' } = req.query;
    if (!linkValido(url)) return res.status(400).json({ error: 'Parâmetro "url" inválido.' });
    if (!['128', '192', '320'].includes(bitrate)) {
        return res.status(400).json({ error: 'Bitrate deve ser 128, 192 ou 320.' });
    }
    try {
        const { buffer, nome } = await baixarAudio(url, bitrate);
        return res.attachment(nome).send(buffer);
    } catch (error) {
        return falha(res, 'ytmp3', error);
    }
});

// GET /download/ytmp4?url=...&quality=720
router.get('/download/ytmp4', async (req, res) => {
    const { url, quality = '720' } = req.query;
    if (!linkValido(url)) return res.status(400).json({ error: 'Parâmetro "url" inválido.' });
    if (!/^(144|240|360|480|720|1080|1440|2160)$/.test(quality)) {
        return res.status(400).json({ error: 'Qualidade inválida.' });
    }
    try {
        const { buffer, nome } = await baixarVideo(url, Number(quality));
        return res.attachment(nome).send(buffer);
    } catch (error) {
        return falha(res, 'ytmp4', error);
    }
});

// POST /shazam (corpo da requisição = arquivo de áudio ou vídeo)
router.post('/shazam', express.raw({ type: () => true, limit: '20mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
        return res.status(400).json({ error: 'Envie o arquivo no corpo da requisição.' })
    }
    try {
        const contentType = req.headers['content-type'] || 'audio/ogg'
        const ext = contentType.includes('video') ? 'mp4' : 'ogg'

        const form = new FormData()
        form.append('file', new Blob([req.body], { type: contentType }), `audio.${ext}`)
        form.append('api_token', process.env.AUDD_TOKEN || 'test')
        form.append('return', 'spotify')

        const resposta = await fetch('https://api.audd.io/', {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(60000),
        })
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`)
        const data = await resposta.json()
        if (data.status !== 'success') {
            throw new Error(data.error?.error_message || 'A API retornou um erro.')
        }
        const track = data.result
        if (!track) return res.status(404).json({ error: 'Música não encontrada.' })

        return res.json({
            title: track.title,
            artist: track.artist,
            album: track.album,
            release: track.release_date,
            spotify: track.spotify?.external_urls?.spotify || null,
        })
    } catch (error) {
        return falha(res, 'shazam', error)
    }
})


module.exports = router;