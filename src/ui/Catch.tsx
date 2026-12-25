import { Component, type ReactNode } from "react";
import { Btn } from "./controls.tsx";
/** If one screen breaks, the rest of Folio stays usable. */
export class Catch extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return <div className="screen"><div className="card stack" role="alert" style={{ textAlign: "center", padding: 28 }}><b>This screen didn't open</b><p className="muted">Nothing you saved is lost.</p><Btn className="btn primary" onClick={() => this.setState({ broken: false })}>Try again</Btn></div></div>;
  }
}
