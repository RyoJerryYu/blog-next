import { type AnchorProps } from "antd";
import { dynamicLoading } from "../Loading/dynamic-loading";

const AnchorDyn = dynamicLoading(
  async () => (await import("./clientComponent/Anchor")).Anchor,
  true
);

export function Anchor(props: AnchorProps) {
  return <AnchorDyn {...props} />;
}
