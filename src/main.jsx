import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// (no StrictMode: the 3-D scene and the data engine are long-lived singletons)
createRoot(document.getElementById('root')).render(<App />);
