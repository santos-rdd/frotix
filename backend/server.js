import app from './app.js';
import { conferirConfiguracaoAuth } from './middleware/auth.js';
import { iniciarRotinaRetencaoPosicoes } from './services/gpsRetentionService.js';


conferirConfiguracaoAuth();

const port = process.env.PORT || 3000;

if (
  process.env.NODE_ENV !== 'development' ||
  process.env.FROTIX_ENABLE_GPS_RETENTION === 'true'
) {
  iniciarRotinaRetencaoPosicoes();
} else {
  console.info('Retenção GPS desabilitada no modo desenvolvimento.');
}

app.listen(port, () => {
  console.log(`Servidor rodando na porta ${port} 🚀`);
});
