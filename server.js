const express = require('express');
const rotas = require('./rotas'); // Importa o módulo local

const app = express();
const PORT = 3000;

// Usa as rotas importadas
app.use('/', rotas);

// Inicia o servidor
app.listen(PORT, () => {
    console.log(`Servidor Express rodando em http://localhost:${PORT}`);
});
