import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';

import articlesRouter from './routes/articles';
import authorsRouter from './routes/authors';
import eventsRouter from './routes/events';
import productsRouter from './routes/products';
import pressStatsRouter from './routes/pressStats';
import authRouter from './routes/auth';
import contactRouter from './routes/contact';
import ordersRouter from './routes/orders';
import playersRouter from './routes/players';
import championshipRouter from './routes/championship';
import awardsRouter from './routes/awards';
import fansRouter from './routes/fans';
import footballDataRouter from './routes/footballData';
import { errorHandler, notFound } from './middleware/errorHandler';
import { authenticateToken } from './middleware/auth';
import { initTickerIO, getTickerItems, broadcastBreakingNews, deleteTickerItem } from './utils/ticker';
import { isValidUUID } from './utils/sections';

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

const envOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((u) => u.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const allowedOrigins = [
  ...envOrigins,
  'http://localhost:3000',
  'http://localhost:3001',
];
// Allow all vercel.app / railway.app / onrender.com subdomains automatically
const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin) return callback(null, true); // server-to-server / curl
    const normalized = origin.replace(/\/+$/, '');
    if (
      allowedOrigins.includes(normalized) ||
      /\.vercel\.app$/.test(normalized) ||
      /\.railway\.app$/.test(normalized) ||
      /\.onrender\.com$/.test(normalized)
    ) {
      callback(null, true);
    } else {
      callback(new Error(`CORS blocked: ${origin}`));
    }
  },
  credentials: true,
};

// Socket.io for real-time breaking news ticker
const io = new SocketIOServer(server, {
  cors: { ...corsOptions, methods: ['GET', 'POST'] },
});
initTickerIO(io);

// Middleware
app.use(cors(corsOptions));
app.use(helmet());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'JW9.US API', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/articles', articlesRouter);
app.use('/api/authors', authorsRouter);
app.use('/api/events', eventsRouter);
app.use('/api/products', productsRouter);
app.use('/api/press-stats', pressStatsRouter);
app.use('/api/contact', contactRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/players', playersRouter);
app.use('/api/championship', championshipRouter);
app.use('/api/awards', awardsRouter);
app.use('/api/fans', fansRouter);
app.use('/api/football-data', footballDataRouter);

// Live Breaking News Ticker API
app.get('/api/ticker', async (req, res, next) => {
  try {
    const raw = req.query.raw === 'true';
    const items = await getTickerItems(15, !raw);
    res.json(items);
  } catch (err) {
    next(err);
  }
});

app.post('/api/ticker', authenticateToken, async (req, res, next) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 240) {
      res.status(400).json({ error: 'Headline text is required (max 240 characters)' });
      return;
    }
    const item = await broadcastBreakingNews(text);
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/ticker/:id', authenticateToken, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    if (!isValidUUID(id)) {
      res.status(400).json({ error: 'Invalid ticker id' });
      return;
    }
    const deleted = await deleteTickerItem(id);
    if (!deleted) {
      res.status(404).json({ error: 'Ticker item not found' });
      return;
    }
    res.json({ message: 'Ticker item deleted', id });
  } catch (err) {
    next(err);
  }
});

// Socket.io — Breaking News Ticker
io.on('connection', async (socket) => {
  console.log(`✅ Client connected: ${socket.id}`);

  // Send current feed to new connection
  const feed = await getTickerItems(10, true);
  socket.emit('ticker:init', feed);

  socket.on('disconnect', () => {
    console.log(`❌ Client disconnected: ${socket.id}`);
  });
});

export { broadcastBreakingNews };

// 404 and error handlers (must be last)
app.use(notFound);
app.use(errorHandler);

const PORT = parseInt(process.env.PORT || '4000');
server.listen(PORT, () => {
  console.log(`🚀 JW9.US API running on port ${PORT}`);
  console.log(`🔌 Socket.io ready for real-time ticker`);
});

export default app;
