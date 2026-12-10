import { Component, type ReactNode } from 'react';
import { LoadError } from './LoadStates';

export class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <LoadError title="Não foi possível abrir a tela" message="Recarregue a página para continuar."
        onRetry={() => window.location.reload()} />;
    }
    return this.props.children;
  }
}
