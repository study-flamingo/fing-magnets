import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './ui/App';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root element not found');
createRoot(rootEl).render(<App />);
