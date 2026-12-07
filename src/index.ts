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
import { errorHandler, notFound } from './middleware/errorHandler';

const app = express();
const server = http.createServer(app);

const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  'http://localhost:3000',
  'http://localhost:3001',
];
// Allow all vercel.app subdomains automatically
const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin) return callback(null, true); // server-to-server / curl
    if (
      allowedOrigins.includes(origin) ||
      /\.vercel\.app$/.test(origin) ||
      /\.railway\.app$/.test(origin)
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

// Socket.io — Breaking News Ticker
const breakingNewsFeed: { id: string; text: string; timestamp: string }[] = [
  { id: '1', text: 'BREAKING: Real Madrid complete historic Champions League comeback against Manchester City', timestamp: new Date().toISOString() },
  { id: '2', text: 'TRANSFER EXCLUSIVE: Kylian Mbappé opens up about PSG future in JW9 interview', timestamp: new Date().toISOString() },
  { id: '3', text: 'MATCH REPORT: Arsenal 3-1 Tottenham — Gunners maintain title charge with North London Derby victory', timestamp: new Date().toISOString() },
  { id: '4', text: 'BREAKING: Barcelona confirm €40M signing of Brazilian wonderkid Gabriel Santos from Palmeiras', timestamp: new Date().toISOString() },
  { id: '5', text: 'EXCLUSIVE: Manchester United plan €80M midfield overhaul ahead of summer transfer window', timestamp: new Date().toISOString() },
  { id: '6', text: 'INJURY UPDATE: Liverpool confirm Mohamed Salah to miss next three matches with hamstring strain', timestamp: new Date().toISOString() },
  { id: '7', text: 'BREAKING: Bayern Munich clinch 12th consecutive Bundesliga title with victory over Dortmund', timestamp: new Date().toISOString() },
  { id: '8', text: 'TRANSFER: Chelsea complete British record £105M signing of Moisés Caicedo from Brighton', timestamp: new Date().toISOString() },
];

io.on('connection', (socket) => {
  console.log(`✅ Client connected: ${socket.id}`);

  // Send current feed to new connection
  socket.emit('ticker:init', breakingNewsFeed.slice(-10));

  socket.on('disconnect', () => {
    console.log(`❌ Client disconnected: ${socket.id}`);
  });
});

// Expose a function to broadcast breaking news (called by admin endpoints or manually)
export function broadcastBreakingNews(headline: string) {
  const item = {
    id: Date.now().toString(),
    text: headline,
    timestamp: new Date().toISOString(),
  };
  breakingNewsFeed.push(item);
  if (breakingNewsFeed.length > 50) breakingNewsFeed.shift();
  io.emit('ticker:update', item);
}

// 404 and error handlers (must be last)
app.use(notFound);
app.use(errorHandler);

const PORT = parseInt(process.env.PORT || '4000');
server.listen(PORT, () => {
  console.log(`🚀 JW9.US API running on port ${PORT}`);
  console.log(`🔌 Socket.io ready for real-time ticker`);
});

export default app;
