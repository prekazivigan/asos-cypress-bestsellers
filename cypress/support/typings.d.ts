// cypress-mochawesome-reporter ships types only for its root entry, not for
// the `/plugin` and `/register` subpaths we import. Declare them here.
declare module 'cypress-mochawesome-reporter/plugin' {
  const plugin: (on: Cypress.PluginEvents) => void;
  export default plugin;
}

declare module 'cypress-mochawesome-reporter/register';
