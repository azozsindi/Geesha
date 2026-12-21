import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initAppServiceWorker} from './lib/pushClient';

initAppServiceWorker();

createRoot(document.getElementById('root')!).render(<App />);
