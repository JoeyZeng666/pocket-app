import { createLibrary } from '@openuidev/react-lang'
import { App, Stack, Grid, Card, Text, Metric, Progress } from './layout.js'
import { Button, Input, Select, Upload } from './fields.js'
import { Image, Table, Records, Chart } from './data.js'
import { Cover, Download, Video } from './media.js'
import { CalendarLink } from './calendar.js'

export { AssetContext } from './assets.js'

export const library = createLibrary({
  root: 'App',
  components: [
    App,
    Stack,
    Grid,
    Card,
    Text,
    Metric,
    Progress,
    Button,
    Input,
    Select,
    Upload,
    Image,
    Cover,
    Download,
    Video,
    CalendarLink,
    Table,
    Records,
    Chart,
  ],
})
