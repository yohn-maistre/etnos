import test from 'node:test'
import assert from 'node:assert/strict'
import {readDate,readTimes,readPlace,readPeriod,readThread,eventIntent,titleFrom,witDate,witInstant,ymdText,hmText,type Read,type Ymd,type Hm} from '../src/events/event-parse.ts'

// Friday 4 December 2026, 10:00 WIT (01:00 UTC).
const FRI=Date.parse('2026-12-04T01:00:00Z')
const day=(r:Read<Ymd>)=>r.state==='found'?ymdText(r.value):r.state
const clock=(r:Read<Hm>)=>r.state==='found'?hmText(r.value):r.state

test('WIT dates: an instant late on the UTC day is already the next day in Jayapura',()=>{
 assert.deepEqual(witDate(Date.parse('2026-12-04T15:30:00Z')),{y:2026,m:12,d:5})
 assert.equal(witInstant({y:2026,m:12,d:5},{h:17,min:0}),Date.parse('2026-12-05T08:00:00Z'))
 // A reply written at 23:30 WIT on Friday: "besok" is Saturday, not Sunday.
 assert.equal(day(readDate('besok kumpul',Date.parse('2026-12-04T14:30:00Z'))),'2026-12-05')
 // Written at 00:30 WIT on Saturday (still Friday in UTC): "besok" is Sunday.
 assert.equal(day(readDate('besok kumpul',Date.parse('2026-12-04T15:30:00Z'))),'2026-12-06')
})

test('relative day words read from the reply time',()=>{
 assert.equal(day(readDate('hari ini tong kumpul',FRI)),'2026-12-04')
 assert.equal(day(readDate('Nanti malam di rumah',FRI)),'2026-12-04')
 assert.equal(day(readDate('malam ini jadi?',FRI)),'2026-12-04')
 assert.equal(day(readDate('Besok sore saja',FRI)),'2026-12-05')
 assert.equal(day(readDate('lusa bagaimana',FRI)),'2026-12-06')
 assert.equal(day(readDate('ok sampai ketemu',FRI)),'none')
 // Words that name no single day.
 for(const t of['besok lusa sa bisa','besok-besok saja','minggu depan','kapan-kapan tong bikin','akhir bulan','tanggal 12 jadi'])assert.equal(day(readDate(t,FRI)),'unclear',t)
 // Two different days in one reply.
 assert.equal(day(readDate('besok atau lusa?',FRI)),'unclear')
 assert.equal(day(readDate('hari ini atau besok',FRI)),'unclear')
})

test('weekday names are the next such day, today included; "depan" is read only when it cannot mean two days',()=>{
 assert.equal(day(readDate('hari Sabtu',FRI)),'2026-12-05')
 assert.equal(day(readDate('Senin pagi',FRI)),'2026-12-07')
 assert.equal(day(readDate('Kamis saja',FRI)),'2026-12-10')
 assert.equal(day(readDate('Jumat ini',FRI)),'2026-12-04')
 assert.equal(day(readDate("Jum'at",FRI)),'2026-12-04')
 assert.equal(day(readDate('hari Minggu',FRI)),'2026-12-06')
 assert.equal(day(readDate('Minggu sore',FRI)),'2026-12-06')
 assert.equal(day(readDate('ahad',FRI)),'2026-12-06')
 // "minggu" alone is "week", and "minggu ini" is "this week".
 assert.equal(day(readDate('minggu ini sibuk',FRI)),'none')
 assert.equal(day(readDate('Jumat depan',FRI)),'2026-12-11')
 assert.equal(day(readDate('Sabtu depan',FRI)),'unclear')
 assert.equal(day(readDate('Sabtu kemarin ramai',FRI)),'none')
})

test('dates with a month name or day/month, with or without a year',()=>{
 assert.equal(day(readDate('12 Desember',FRI)),'2026-12-12')
 assert.equal(day(readDate('tanggal 12 Des',FRI)),'2026-12-12')
 assert.equal(day(readDate('3 Januari',FRI)),'2027-01-03')
 assert.equal(day(readDate('1 Desember',FRI)),'2027-12-01')
 assert.equal(day(readDate('20 Februari 2027',FRI)),'2027-02-20')
 assert.equal(day(readDate('tgl 25/12',FRI)),'2026-12-25')
 assert.equal(day(readDate('25/12/2026',FRI)),'2026-12-25')
 assert.equal(day(readDate('31 November',FRI)),'unclear')
 assert.equal(day(readDate('30 Februari 2027',FRI)),'unclear')
 // A weekday beside a date checks it.
 assert.equal(day(readDate('Sabtu, 12 Desember',FRI)),'2026-12-12')
 assert.equal(day(readDate('Minggu 12 Desember',FRI)),'unclear')
 assert.equal(day(readDate('12 atau 13 Desember',FRI)),'unclear')
 assert.equal(day(readDate('12 Desember atau 19 Desember',FRI)),'unclear')
 // Prices and counts are not dates.
 assert.equal(day(readDate('iuran Rp 25.000, 5-7 orang',FRI)),'none')
})

test('clock times: 24-hour forms, jam/pukul with a part of day, and nothing guessed',()=>{
 assert.equal(clock(readTimes('17.00').start),'17:00')
 assert.equal(clock(readTimes('pukul 19:30').start),'19:30')
 assert.equal(clock(readTimes('jam 19').start),'19:00')
 assert.equal(clock(readTimes('jam 5 sore').start),'17:00')
 assert.equal(clock(readTimes('jam 5an sore').start),'17:00')
 assert.equal(clock(readTimes('jam 7 malam').start),'19:00')
 assert.equal(clock(readTimes('jam 7 pagi').start),'07:00')
 assert.equal(clock(readTimes('jam 12 siang').start),'12:00')
 assert.equal(clock(readTimes('jam 1 siang').start),'13:00')
 assert.equal(clock(readTimes('jam 4.30 sore').start),'16:30')
 assert.equal(clock(readTimes('besok sore, jam 5 kumpul').start),'17:00','the part of day in the same reply')
 assert.equal(clock(readTimes('07.00 kumpul').start),'07:00','a written clock time is already a time')
 // A bare hour that could be morning or evening.
 assert.equal(clock(readTimes('jam 5').start),'unclear')
 assert.equal(clock(readTimes('jam 7 ya').start),'unclear')
 // ...unless the thread already said which part of the day.
 assert.equal(clock(readTimes('jam 5',"sore").start),'17:00')
 assert.equal(clock(readTimes('jam 9',"pagi").start),'09:00')
 // Hours that do not fit the part of day, two different hours, other time zones.
 assert.equal(clock(readTimes('jam 5 malam').start),'unclear')
 assert.equal(clock(readTimes('jam 9 sore').start),'unclear')
 assert.equal(clock(readTimes('jam 12 malam').start),'unclear')
 assert.equal(clock(readTimes('jam 5 atau jam 6 sore').start),'unclear')
 assert.equal(clock(readTimes('jam 17.00 WIB').start),'unclear')
 assert.equal(clock(readTimes('jam 17.00 WIT').start),'17:00')
 assert.equal(clock(readTimes('besok pagi atau sore, jam 5').start),'unclear')
 // Not times: prices, counts, phone numbers, dates written with dots.
 for(const t of['Rp 25.000','5-7 orang','0812-3456-7890','12.12.2026','km 1.5'])assert.equal(clock(readTimes(t).start),'none',t)
 // A greeting or something past is not the part of day for the plan.
 assert.equal(clock(readTimes('selamat pagi, jam 5 di sana',"sore").start),'17:00')
 assert.equal(readPeriod('selamat malam semua'),null)
 assert.equal(readPeriod('tadi pagi hujan'),null)
})

test('start and end: ranges and "sampai"',()=>{
 let r=readTimes('17.00-21.00');assert.equal(clock(r.start),'17:00');assert.equal(clock(r.end),'21:00')
 r=readTimes('jam 5 sampai jam 9 malam');assert.equal(clock(r.start),'unclear','5 malam is not an evening hour')
 r=readTimes('jam 7 sampai 10 malam');assert.equal(clock(r.start),'19:00');assert.equal(clock(r.end),'22:00')
 r=readTimes('jam 5 sore sampai jam 9 malam');assert.equal(clock(r.start),'17:00');assert.equal(clock(r.end),'21:00')
 r=readTimes('mulai jam 4 sore, selesai jam 8 malam');assert.equal(clock(r.start),'16:00');assert.equal(clock(r.end),'20:00')
 r=readTimes('sampai jam 22.00');assert.equal(clock(r.start),'none');assert.equal(clock(r.end),'22:00')
})

test('places: the words after di, ke, tempat or lokasi, as written',()=>{
 const place=(t:string)=>{const r=readPlace(t);return r.state==='found'?r.value:r.state}
 assert.equal(place('bakar-bakar di Base-G jam 5 sore'),'Base-G')
 assert.equal(place('Kumpul di rumah Bapa Yan saja'),'rumah Bapa Yan')
 assert.equal(place('Lokasi: Pantai Holtekamp, bawa ikan'),'Pantai Holtekamp')
 assert.equal(place('di gereja'),'gereja')
 assert.equal(place('ko di mana?'),'none')
 assert.equal(place('sa su di sini'),'none')
 assert.equal(place('nanti sa kabari di grup'),'none')
 assert.equal(place('di Base-G atau di Pantai Hamadi?'),'unclear')
})

test('a thread: the latest reply that names a field wins, each field names its reply, unclear stays empty',()=>{
 const at=(h:number)=>FRI+h*3600000
 const posts=[
  {id:'root',text:'Gimana kalau tong bakar-bakar di Base-G?',created:at(0)},
  {id:'r1',text:'Besok sore bisa',created:at(1)},
  {id:'r2',text:'jam 4 atau jam 5?',created:at(2)},
  {id:'r3',text:'Jam 5 saja',created:at(3)},
  {id:'r4',text:'@aksara tolong bikin acaranya',created:at(4)},
 ]
 const r=readThread(posts)
 assert.deepEqual(r.title,{value:'Bakar-bakar di Base-G',source:'root',state:'found'})
 assert.deepEqual(r.date,{value:'2026-12-05',source:'r1',state:'found'})
 assert.deepEqual(r.start,{value:'17:00',source:'r3',state:'found'})
 assert.deepEqual(r.end,{value:null,source:null,state:'none'})
 assert.deepEqual(r.place,{value:'Base-G',source:'root',state:'found'})
 // Stop before the agreement: the hour is unclear and cites the reply that made it so.
 const open=readThread(posts.slice(0,3))
 assert.deepEqual(open.start,{value:null,source:'r2',state:'unclear'})
 // A thread with no part of day leaves a bare hour unclear.
 assert.equal(readThread([{id:'a',text:'Rapat besok',created:at(0)},{id:'b',text:'jam 7',created:at(1)}]).start.state,'unclear')
 assert.equal(titleFrom('  Ibadah syukur  ','x'),'Ibadah syukur')
 assert.equal(titleFrom(undefined,'Gimana kalau tong bakar-bakar di Kota Jayapura hari Sabtu jam 5?'),'Bakar-bakar di Kota Jayapura')
 assert.equal(titleFrom(undefined,'Latihan paduan suara besok 17.00'),'Latihan paduan suara')
 assert.equal(titleFrom(undefined,'Jam berapa?'),'Jam berapa')
 assert.equal(titleFrom(undefined,'[@Aksara](/people/x) ayo latihan suling. Bawa air'),'Latihan suling')
})

test('intent: listing and drafting need an Aksara mention; the range follows the question',()=>{
 assert.equal(eventIntent('hari ini ada acara apa',FRI),null)
 assert.deepEqual(eventIntent('[@Aksara](/people/abc) tolong bikin acaranya',FRI),{kind:'draft'})
 assert.deepEqual(eventIntent('@aksara buatkan event dari obrolan ini',FRI),{kind:'draft'})
 const today=eventIntent('@aksara hari ini ada acara apa?',FRI)
 assert.equal(today?.kind,'list');if(today?.kind==='list'){assert.deepEqual(today.from,{y:2026,m:12,d:4});assert.equal(today.days,1)}
 const week=eventIntent('@Aksara acara minggu ini apa saja',FRI)
 assert.equal(week?.kind==='list'&&week.days,7)
 const any=eventIntent('@aksara ada acara ka?',FRI)
 assert.equal(any?.kind==='list'&&any.days,30)
 const sat=eventIntent('@aksara hari Sabtu ada acara apa',FRI)
 assert.equal(sat?.kind==='list'&&ymdText(sat.from),'2026-12-05')
 assert.equal(eventIntent('@aksara siapa nama danau ini?',FRI),null)
 assert.equal(eventIntent('@aksara acaranya seru',FRI),null)
})
