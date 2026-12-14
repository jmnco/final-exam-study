let render = () => {};

export function setRenderer(fn) {
  render = fn;
}

export function requestRender(options) {
  render(options);
}
