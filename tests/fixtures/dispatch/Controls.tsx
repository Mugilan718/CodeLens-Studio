import React from "react";

type ButtonProps = React.ComponentProps<"button">;

function ControlButton(props: ButtonProps) {
  return <button {...props} />;
}

export function ForwardedControl(props: ButtonProps) {
  return <ControlButton {...props} />;
}

export function DispatchControl({
  dispatch,
}: {
  dispatch: (lane: string) => Promise<void>;
}) {
  return (
    <button onClick={() => Promise.resolve("component-adapter").then(dispatch)}>
      Adapt callback
    </button>
  );
}

type SubmitProps = { submit: () => Promise<void>; label: string };

function SubmitButton({ submit, label }: SubmitProps) {
  return <button {...{ onClick: submit }}>{label}</button>;
}

export function ForwardedSubmit(props: SubmitProps) {
  return <SubmitButton {...props} />;
}

export function StatusText({ formatLabel }: { formatLabel: () => string }) {
  return <p>{formatLabel()}</p>;
}

export function RenderStatus({ renderLabel }: { renderLabel: () => string }) {
  return <p>{renderLabel()}</p>;
}

export function RenderPanel({
  children,
}: {
  children: (value: string) => React.ReactNode;
}) {
  return <section>{children("Ready")}</section>;
}

export function ForwardedPanel(
  props: React.ComponentProps<typeof RenderPanel>,
) {
  return <RenderPanel {...props} />;
}
