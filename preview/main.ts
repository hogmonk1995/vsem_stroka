import { createApp } from 'vue'
import Demo from './Demo.vue'
import { VsemStrokaPlugin } from '../src/index.js'

createApp(Demo).use(VsemStrokaPlugin).mount('#app')
