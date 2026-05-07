import Telnyx from 'telnyx';
import { env } from './env';

const telnyxClient = new Telnyx({ apiKey: env.TELNYX_API_KEY });

export default telnyxClient;
