const express = require('express');
const router = express.Router();

// Rota principal
router.get('/', (req, res) => {
    res.send(`
    <h1>Página Inicial com Express</h1>
    <p>Site rodando com CommonJS!</p>
    <a href="/sobre">Ir para Sobre</a>
  `);
});

// Rota sobre
router.get('/sobre', (req, res) => {
    res.send(`
    <h1>Sobre Nós</h1>
    <p>Rota gerenciada pelo Express Router.</p>
    <a href="/">Voltar para Início</a>
  `);
});

module.exports = router;
