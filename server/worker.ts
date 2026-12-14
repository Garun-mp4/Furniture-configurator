import {config} from './config'
import {DB} from './db'
import {runJobs} from './jobs'
const db=new DB(config())
try{await runJobs(db,undefined,100)}finally{db.close()}
