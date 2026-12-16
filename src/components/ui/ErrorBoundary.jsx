import { Component } from 'react';
import Button from './Button';
import { ErrorState } from './States';
import { crash as t } from '../../i18n/he';

// Catches a render error below it, so one broken screen never turns the whole app white.
//   * default: an error message in place of the screen, with "try again" (draws it again) and "reload page".
//   * fallback: a function ({ error, reset }) => node, for a small local message (e.g. one field's preview).
//   * resetKey: when it changes (another page, the text changed) the boundary tries again by itself.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, key: props.resetKey };
    this.reset = () => this.setState({ error: null });
  }

  static getDerivedStateFromError(error) { return { error }; }

  static getDerivedStateFromProps(props, state) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error, info) {
    console.error(error, info?.componentStack); // eslint-disable-line no-console
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback({ error, reset: this.reset });
    return (
      <ErrorState message={t.message} onRetry={this.reset}>
        <Button variant="secondary" onClick={() => window.location.reload()}>{t.reload}</Button>
      </ErrorState>
    );
  }
}
