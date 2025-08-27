import { ChannelManager } from "./ChannelManagerClass";
import { HttpChannel } from "./HttpChannel";

// https://jsonplaceholder.typicode.com/posts
// https://httpbin.org/get
// https://api.publicapis.org/entries
// https://dog.ceo/api/breeds/image/random
// https://pokeapi.co/api/v2/pokemon

// https://httpstat.us/200
// https://httpstat.us/503
// https://httpstat.us/504?sleep=2000

export const allAvailable = [
  new HttpChannel({
    id: "jsonplaceholder.typicode.com",
    url: "https://jsonplaceholder.typicode.com",
    priority: 1,
  }),
  new HttpChannel({
    id: "pokeapi.co/api/v2",
    url: "https://pokeapi.co/api/v2",
    priority: 3,
  }),
];

export const allUnavailable = [
  new HttpChannel({
    id: "httpstat 503",
    url: "https://httpstat.us/503",
    priority: 1,
  }),
  new HttpChannel({
    id: "httpstat 500",
    url: "https://httpstat.us/500",
    priority: 2,
  }),
  new HttpChannel({
    id: "httpstat 501",
    url: "https://httpstat.us/501",
    priority: 3,
  }),
  new HttpChannel({
    id: "httpstat 403",
    url: "https://httpstat.us/403",
    priority: 4,
  }),
];

export const someUnavailable = [
  new HttpChannel({
    id: "httpstat 501",
    url: "https://httpstat.us/501",
    priority: 1,
  }),
  new HttpChannel({
    id: "httpstat 403",
    url: "https://httpstat.us/403",
    priority: 2,
  }),

  new HttpChannel({
    id: "jsonplaceholder.typicode.com",
    url: "https://jsonplaceholder.typicode.com",
    priority: 3,
  }),
  new HttpChannel({
    id: "pokeapi.co/api/v2",
    url: "https://pokeapi.co/api/v2",
    priority: 4,
  }),
];
