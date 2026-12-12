#!/usr/bin/env node
import { App } from 'aws-cdk-lib/core'
import { DevComputeStack } from '../lib/dev-compute-stack'
import { InfraStack } from '../lib/infra-stack'

const app = new App()
const env = {
  account: '071732232077',
  region: 'eu-west-2',
}

new InfraStack(app, 'MessagingDevRegistry', { env })
new DevComputeStack(app, 'MessagingDevCompute', { env })
