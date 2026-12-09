import express from 'express';
import multer from 'multer';
import authRoutes from './routes/authRoutes.js';
import financeiroRoutes from './routes/financeiroRoutes.js';
import resumoRoutes from './routes/resumoRoutes.js';
import frotaRoutes from './routes/frotaRoutes.js';
import comprovantesRoutes from './routes/comprovantesRoutes.js';
import { categoriasRoutes, formasRoutes, usuariosRoutes } from './routes/cadastrosRoutes.js';
import financialRoutes from './routes/financialRoutes.js';
import { randomUUID } from 'node:crypto';
import { logSyncDiagnostic } from './services/syncDiagnosticLogger.js';


const app = express();


app.use((req, res, next) => {
    const recebido = String(req.headers['x-correlation-id'] || '');
    const correlationId = /^[A-Za-z0-9._:-]{1,64}$/.test(recebido)
        ? recebido
        : randomUUID();
    req.syncCorrelationId = correlationId;
    res.setHeader('X-Correlation-ID', correlationId);

    const rotaSincronizacao = req.method === 'GET' && req.path === '/' ||
        req.method === 'POST' && ['/financeiro/transacoes', '/comprovantes/upload'].includes(req.path);
    if (rotaSincronizacao) {
        const iniciadoEm = Date.now();
        logSyncDiagnostic('http_request_received', {
            correlationId,
            method: req.method,
            route: req.path,
        });

        res.on('finish', () => {
            logSyncDiagnostic('http_response_finished', {
                correlationId,
                idLocal: req.body?.idLocal,
                usuarioId: req.usuario?.id,
                method: req.method,
                route: req.path,
                httpStatus: res.statusCode,
                details: { duracaoMs: Date.now() - iniciadoEm },
            });
        });
    }

    next();
});


app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Correlation-ID');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }
    next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/', (req, res) => res.json({ sucesso: true, servico: 'frotix-backend' }));


app.use('/auth', authRoutes);
app.use('/financeiro', financeiroRoutes);
app.use('/resumo', resumoRoutes);
app.use('/categorias', categoriasRoutes);
app.use('/formas-pagamento', formasRoutes);
app.use('/usuarios', usuariosRoutes);
app.use('/frota', frotaRoutes);
app.use('/comprovantes', comprovantesRoutes);
app.use('/financial', financialRoutes);

app.use((req, res) => res.status(404).json({ sucesso: false, erro: 'Rota não encontrada.' }));



app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ sucesso: false, erro: 'JSON malformado ou inválido no corpo da requisição.' });
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'O arquivo passa de 10 MB.' : 'Arquivo inválido.';
    return res.status(400).json({ sucesso: false, erro: msg });
  }
  logSyncDiagnostic('http_unhandled_error', {
    correlationId: req.syncCorrelationId,
    idLocal: req.body?.idLocal,
    usuarioId: req.usuario?.id,
    method: req.method,
    route: req.path,
    httpStatus: 500,
    stage: 'express_error_handler',
    errorCode: err?.code || err?.name,
  });
  return res.status(500).json({ sucesso: false, erro: 'Erro interno no servidor.' });
});

export default app;
