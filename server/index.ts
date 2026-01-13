import { createServer } from 'node:http';
import net from 'node:net';
import { serve } from '@hono/node-server';
import { createNodeWebSocket } from '@hono/node-ws';
import { Hono } from 'hono';

const app = new Hono();

// Hazkeyサーバーのソケットパス (Swift側の設定に合わせる)
// 実行ユーザーのUIDを確認してください (id -u)
const UNIX_SOCKET_PATH = `/tmp/hazkey-server.${process.getuid()}.sock`;

const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({
  server: createServer(app.fetch)
});

app.get(
  '/ws',
  upgradeWebSocket((c) => {
    // Unixドメインソケットへのコネクション
    let udsSocket: net.Socket | null = null;

    return {
      onOpen: (_event, ws) => {
        console.log('WebSocket connection opened');

        // Swiftサーバーへ接続開始
        udsSocket = net.createConnection(UNIX_SOCKET_PATH);

        udsSocket.on('data', (data) => {
          // UDSから来たバイナリをそのままWebSocketでクライアントに返す
          ws.send(data);
        });

        udsSocket.on('error', (err) => {
          console.error('UDS Socket Error:', err);
          ws.close(1011, 'UDS connection failed');
        });

        udsSocket.on('close', () => {
          console.log('UDS connection closed');
          ws.close();
        });
      },

      onMessage: (event, _ws) => {
        // WebSocketから来たバイナリをそのままUDSに流し込む
        // event.data は ArrayBuffer または Buffer
        if (udsSocket && udsSocket.writable) {
          const payload = event.data instanceof ArrayBuffer 
            ? Buffer.from(event.data) 
            : event.data;
          
          udsSocket.write(payload);
        }
      },

      onClose: () => {
        console.log('WebSocket connection closed');
        if (udsSocket) {
          udsSocket.end();
          udsSocket = null;
        }
      },

      onError: (err) => {
        console.error('WebSocket Error:', err);
      },
    };
  })
);

const server = serve({
  fetch: app.fetch,
  port: 3000,
});

injectWebSocket(server);
console.log('Hono WebSocket Gateway started on ws://localhost:3000/ws');
