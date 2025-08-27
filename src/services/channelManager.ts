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

const manager = new ChannelManager([
  new HttpChannel({
    id: "jsonplaceholder",
    url: "https://jsonplaceholder.typicode.com",
    priority: 4,
  }),
  new HttpChannel({
    id: "httpbin",
    url: "https://httpbin.org",
    priority: 3,
  }),
  new HttpChannel({
    id: "httpstat 503",
    url: "https://httpstat.us/503",
    priority: 1,
  }),
  new HttpChannel({
    id: "api.publicapis.org",
    url: "https://api.publicapis.org",
    priority: 2,
  }),
]);

let initialized = false;

export async function getManager(): Promise<ChannelManager> {
  if (!initialized) {
    await manager.init();
    initialized = true;
  }
  return manager;
}
