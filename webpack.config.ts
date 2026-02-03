import path from 'path';
import { fileURLToPath } from 'url';
import type { Configuration } from 'webpack';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const config: Configuration = {
  mode: 'development',
  entry: path.resolve(__dirname, 'src', 'index.tsx'),
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.js',
    publicPath: '/',
    clean: true,
  },
  resolve: {
    extensions: ['.ts', '.tsx', '.js'],
    alias: {
      ol: path.resolve(__dirname, '..', 'openlayers', 'src', 'ol'),
    },
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: 'ts-loader',
        exclude: /node_modules/,
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader'],
      },
    ],
  },
  devServer: {
    static: {
      directory: path.resolve(__dirname, 'public'),
    },
    hot: true,
    historyApiFallback: true,

    // Слушаем IPv4 на всех интерфейсах (важно для WSL)
    host: '0.0.0.0',
    port: 9001,

    // Чтобы Windows/браузер могли ходить не только на "localhost"
    allowedHosts: 'all',

    // Чтобы клиент WDS/WS не пытался цепляться к localhost
    client: {
      webSocketURL: {
        hostname: '0.0.0.0',
        port: 9001,
        protocol: 'ws',
      },
    },

    // (Опционально) чтобы сервер печатал адреса “как есть”, без подмен
    // это влияет на лог, не на биндинг
    compress: true,
  },
  devtool: 'source-map',
};

export default config;
