import '@/assets/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FeedbackPage } from './FeedbackPage';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <FeedbackPage />
    </StrictMode>,
  );
}
