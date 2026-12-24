const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const test = require('node:test');
const { validReportDateRange, sendPdfReport, sendAssessmentResultsPdf } = require('../utils/report-pdf');

test('validates ISO date ranges including leap days and ordering', () => {
  assert.equal(validReportDateRange('2024-02-29','2024-03-01'),true);
  assert.equal(validReportDateRange('2023-02-29','2023-03-01'),false);
  assert.equal(validReportDateRange('2024-03-02','2024-03-01'),false);
  assert.equal(validReportDateRange('not-a-date','2024-03-01'),false);
});

test('creates a valid multi-page PDF with attachment headers', async () => {
  const chunks=[];
  const headers={};
  const response=new Writable({
    write(chunk,encoding,callback){chunks.push(chunk);callback();}
  });
  response.setHeader=(name,value)=>{headers[name]=value;};
  const finished=new Promise((resolve,reject)=>{
    response.once('finish',resolve);
    response.once('error',reject);
  });
  sendPdfReport(response,{
    title:'Class Attendance Report',
    subtitle:'Class 8 | 2026-01-01 to 2026-01-31',
    headers:['Roll','Student','Present'],
    rows:Array.from({length:80},(_,index)=>[String(index+1),`Student ${index+1}`,index%2?'Present':'Absent']),
    filename:'class-attendance.pdf'
  });
  await finished;
  const pdf=Buffer.concat(chunks);
  const pdfText=pdf.toString('latin1');
  assert.equal(pdf.subarray(0,5).toString('ascii'),'%PDF-');
  assert.equal(headers['Content-Type'],'application/pdf');
  assert.equal(headers['Content-Disposition'],'attachment; filename="class-attendance.pdf"');
  assert.ok((pdfText.match(/\/Type \/Page\b/g)||[]).length>1);
});

test('creates a styled assessment PDF with roster and attendance totals', async () => {
  const chunks=[];
  const headers={};
  const response=new Writable({
    write(chunk,encoding,callback){chunks.push(chunk);callback();}
  });
  response.setHeader=(name,value)=>{headers[name]=value;};
  const finished=new Promise((resolve,reject)=>{
    response.once('finish',resolve);
    response.once('error',reject);
  });
  sendAssessmentResultsPdf(response,{
    assessment:{name:'Test 2',class_name:'2nd Year',subject_name:'English',examination_date:'2026-12-23',total_marks:50},
    teacher:{name:'Assigned Teacher',phone:'03000000000',email:'teacher@example.edu'},
    students:[
      {roll_number:'001',name:'Student One',obtained_marks:20},
      {roll_number:'002',name:'Student Two',obtained_marks:null},
      {roll_number:'003',name:'Student Three',obtained_marks:0}
    ],
    filename:'2nd_Year_English_Test_2.pdf'
  });
  await finished;
  const pdf=Buffer.concat(chunks);
  assert.equal(pdf.subarray(0,5).toString('ascii'),'%PDF-');
  assert.equal(headers['Content-Type'],'application/pdf');
  assert.equal(headers['Content-Disposition'],'attachment; filename="2nd_Year_English_Test_2.pdf"');
  const mediaBox=pdf.toString('latin1').match(/\/MediaBox\s+\[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(mediaBox);
  assert.ok(Number(mediaBox[1])<Number(mediaBox[2]),'assessment PDF pages should be portrait');
});
