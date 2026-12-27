import { Component, type ReactNode } from "react";

/** `held` の間は、中身を描き直さず、直前に見えていたままにする。 */
export class HoldDisplay extends Component<{ held: boolean; children: ReactNode }> {
    override shouldComponentUpdate(next: { held: boolean }): boolean {
        return !next.held;
    }

    override render(): ReactNode {
        return this.props.children;
    }
}
