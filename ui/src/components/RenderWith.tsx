import React from 'react';

/**
 * Draws `render(arg)` as its own component. A native sheet hands its close function to content
 * built from a function; the close function reads refs only when pressed, and drawing the content
 * here keeps that out of the sheet's own render.
 */
export default function RenderWith<A>({
  render,
  arg,
}: {
  render: (arg: A) => React.ReactNode;
  arg: A;
}): React.JSX.Element {
  return <>{render(arg)}</>;
}
