import { createRoot } from 'react-dom/client';

import 'ol/ol.css';
import { AppView } from './view/AppView';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

createRoot(rootElement).render(<AppView />);
